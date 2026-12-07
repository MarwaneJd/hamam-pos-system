using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using HammamAPI.Application.DTOs;
using HammamAPI.Application.Services;
using HammamAPI.Domain.Entities;
using HammamAPI.Domain.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.Tokens;

namespace HammamAPI.Application.Services.Implementations;

/// <summary>
/// Implémentation du service d'authentification avec JWT
/// </summary>
public class AuthService : IAuthService
{
    private readonly IEmployeRepository _employeRepository;
    private readonly IRefreshTokenRepository _refreshTokenRepository;
    private readonly IConfiguration _configuration;

    public AuthService(
        IEmployeRepository employeRepository,
        IRefreshTokenRepository refreshTokenRepository,
        IConfiguration configuration)
    {
        _employeRepository = employeRepository;
        _refreshTokenRepository = refreshTokenRepository;
        _configuration = configuration;
    }

    /// <summary>
    /// Enregistre le jeton en base (seulement son hash). Avant : dictionnaire en mémoire dans un service
    /// Scoped, donc vidé à la fin de chaque requête — le renouvellement de session ne marchait jamais.
    /// </summary>
    private async Task StoreRefreshTokenAsync(Guid employeId, string refreshToken)
    {
        var days = int.TryParse(_configuration["JwtSettings:RefreshTokenDays"], out var d) && d > 0 ? d : 30;
        await _refreshTokenRepository.AddAsync(new RefreshToken
        {
            Id = Guid.NewGuid(),
            EmployeId = employeId,
            TokenHash = HashToken(refreshToken),
            CreatedAt = DateTime.UtcNow,
            ExpiresAt = DateTime.UtcNow.AddDays(days)
        });
    }

    private static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    public async Task<LoginResponse?> LoginAsync(LoginRequest request)
    {
        // Récupérer tous les employés avec ce username (peut être plusieurs dans différents hammams)
        var employes = await _employeRepository.GetAllByUsernameAsync(request.Username);
        
        if (!employes.Any())
            return null;

        // Chercher l'employé avec le bon mot de passe
        Domain.Entities.Employe? employe = null;
        foreach (var emp in employes)
        {
            if (BCrypt.Net.BCrypt.Verify(request.Password, emp.PasswordHash))
            {
                employe = emp;
                break;
            }
        }

        if (employe == null)
            return null;

        // Mettre à jour la date de dernière connexion
        await _employeRepository.UpdateLastLoginAsync(employe.Id);

        // Générer les tokens
        var token = GenerateJwtToken(employe);
        var refreshToken = GenerateRefreshToken();

        await _refreshTokenRepository.PurgeAsync();
        await StoreRefreshTokenAsync(employe.Id, refreshToken);

        var expiresAt = DateTime.UtcNow.AddHours(
            int.Parse(_configuration["JwtSettings:ExpirationHours"] ?? "8")
        );

        return new LoginResponse(
            Token: token,
            RefreshToken: refreshToken,
            ExpiresAt: expiresAt,
            Employe: new EmployeDto(
                Id: employe.Id,
                Username: employe.Username,
                Nom: employe.Nom,
                Prenom: employe.Prenom,
                HammamId: employe.HammamId,
                HammamNom: employe.Hammam?.Nom ?? "",
                HammamNomArabe: employe.Hammam?.NomArabe ?? "",
                HammamPrefixeTicket: employe.Hammam?.PrefixeTicket ?? 100000,
                Langue: employe.Langue,
                Role: employe.Role.ToString(),
                Actif: employe.Actif,
                CreatedAt: employe.CreatedAt,
                LastLoginAt: employe.LastLoginAt
            )
        );
    }

    public async Task<LoginResponse?> RefreshTokenAsync(string refreshToken)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
            return null;

        // Trouver le jeton actif (non révoqué, non expiré) en base
        var stored = await _refreshTokenRepository.GetActiveByHashAsync(HashToken(refreshToken));
        if (stored == null)
            return null;

        var employe = await _employeRepository.GetByIdAsync(stored.EmployeId);

        if (employe == null || !employe.Actif)
            return null;

        // Rotation : l'ancien jeton ne sert qu'une fois
        await _refreshTokenRepository.RevokeAsync(stored);

        // Générer de nouveaux tokens
        var newToken = GenerateJwtToken(employe);
        var newRefreshToken = GenerateRefreshToken();

        await StoreRefreshTokenAsync(employe.Id, newRefreshToken);

        var expiresAt = DateTime.UtcNow.AddHours(
            int.Parse(_configuration["JwtSettings:ExpirationHours"] ?? "8")
        );

        return new LoginResponse(
            Token: newToken,
            RefreshToken: newRefreshToken,
            ExpiresAt: expiresAt,
            Employe: new EmployeDto(
                Id: employe.Id,
                Username: employe.Username,
                Nom: employe.Nom,
                Prenom: employe.Prenom,
                HammamId: employe.HammamId,
                HammamNom: employe.Hammam?.Nom ?? "",
                HammamNomArabe: employe.Hammam?.NomArabe ?? "",
                HammamPrefixeTicket: employe.Hammam?.PrefixeTicket ?? 100000,
                Langue: employe.Langue,
                Role: employe.Role.ToString(),
                Actif: employe.Actif,
                CreatedAt: employe.CreatedAt,
                LastLoginAt: employe.LastLoginAt
            )
        );
    }

    public async Task<bool> LogoutAsync(Guid employeId)
    {
        await _refreshTokenRepository.RevokeAllForEmployeAsync(employeId);
        return true;
    }

    public Task<bool> ValidateTokenAsync(string token)
    {
        var tokenHandler = new JwtSecurityTokenHandler();
        var key = Encoding.UTF8.GetBytes(_configuration["JwtSettings:Secret"]!);

        try
        {
            tokenHandler.ValidateToken(token, new TokenValidationParameters
            {
                ValidateIssuerSigningKey = true,
                IssuerSigningKey = new SymmetricSecurityKey(key),
                ValidateIssuer = true,
                ValidIssuer = _configuration["JwtSettings:Issuer"],
                ValidateAudience = true,
                ValidAudience = _configuration["JwtSettings:Audience"],
                ValidateLifetime = true,
                ClockSkew = TimeSpan.Zero
            }, out _);

            return Task.FromResult(true);
        }
        catch
        {
            return Task.FromResult(false);
        }
    }

    public string GenerateRandomPassword(int length = 10)
    {
        const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%";
        var random = new Random();
        return new string(Enumerable.Repeat(chars, length)
            .Select(s => s[random.Next(s.Length)]).ToArray());
    }

    private string GenerateJwtToken(Domain.Entities.Employe employe)
    {
        var key = Encoding.UTF8.GetBytes(_configuration["JwtSettings:Secret"]!);
        var tokenHandler = new JwtSecurityTokenHandler();

        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, employe.Id.ToString()),
            new(ClaimTypes.Name, employe.Username),
            new("HammamId", employe.HammamId.ToString()),
            new(ClaimTypes.Role, employe.Role.ToString()),
            new("Langue", employe.Langue)
        };

        var tokenDescriptor = new SecurityTokenDescriptor
        {
            Subject = new ClaimsIdentity(claims),
            Expires = DateTime.UtcNow.AddHours(
                int.Parse(_configuration["JwtSettings:ExpirationHours"] ?? "8")
            ),
            Issuer = _configuration["JwtSettings:Issuer"],
            Audience = _configuration["JwtSettings:Audience"],
            SigningCredentials = new SigningCredentials(
                new SymmetricSecurityKey(key),
                SecurityAlgorithms.HmacSha256Signature
            )
        };

        var token = tokenHandler.CreateToken(tokenDescriptor);
        return tokenHandler.WriteToken(token);
    }

    private static string GenerateRefreshToken()
    {
        var randomNumber = new byte[64];
        using var rng = RandomNumberGenerator.Create();
        rng.GetBytes(randomNumber);
        return Convert.ToBase64String(randomNumber);
    }
}
