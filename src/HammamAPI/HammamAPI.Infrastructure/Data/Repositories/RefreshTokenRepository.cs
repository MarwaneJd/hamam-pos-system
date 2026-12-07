using HammamAPI.Domain.Entities;
using HammamAPI.Domain.Interfaces;
using Microsoft.EntityFrameworkCore;

namespace HammamAPI.Infrastructure.Data.Repositories;

/// <summary>
/// Jetons de rafraîchissement persistés en base (avant : dictionnaire en mémoire, perdu à chaque requête
/// car le service d'authentification est Scoped, et à chaque redémarrage de l'API).
/// </summary>
public class RefreshTokenRepository : IRefreshTokenRepository
{
    private readonly HammamDbContext _context;

    public RefreshTokenRepository(HammamDbContext context)
    {
        _context = context;
    }

    public async Task AddAsync(RefreshToken token)
    {
        _context.RefreshTokens.Add(token);
        await _context.SaveChangesAsync();
    }

    public Task<RefreshToken?> GetActiveByHashAsync(string tokenHash)
    {
        var now = DateTime.UtcNow;
        return _context.RefreshTokens
            .FirstOrDefaultAsync(r => r.TokenHash == tokenHash && r.RevokedAt == null && r.ExpiresAt > now);
    }

    public async Task RevokeAsync(RefreshToken token)
    {
        token.RevokedAt = DateTime.UtcNow;
        await _context.SaveChangesAsync();
    }

    public Task RevokeAllForEmployeAsync(Guid employeId)
    {
        var now = DateTime.UtcNow;
        return _context.RefreshTokens
            .Where(r => r.EmployeId == employeId && r.RevokedAt == null)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.RevokedAt, now));
    }

    public Task<int> PurgeAsync()
    {
        var now = DateTime.UtcNow;
        var revokedLimit = now.AddDays(-7);
        return _context.RefreshTokens
            .Where(r => r.ExpiresAt < now || (r.RevokedAt != null && r.RevokedAt < revokedLimit))
            .ExecuteDeleteAsync();
    }
}
