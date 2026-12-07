using System;

namespace HammamAPI.Domain.Entities;

/// <summary>
/// Jeton de rafraîchissement de session (tableau de bord).
/// Stocké en base pour survivre aux redémarrages de l'API ; seul son hash SHA-256 est conservé,
/// jamais le jeton lui-même.
/// </summary>
public class RefreshToken
{
    public Guid Id { get; set; }

    public Guid EmployeId { get; set; }

    /// <summary>SHA-256 du jeton (hexadécimal, 64 caractères)</summary>
    public string TokenHash { get; set; } = string.Empty;

    public DateTime CreatedAt { get; set; }

    public DateTime ExpiresAt { get; set; }

    /// <summary>Renseigné quand le jeton a été utilisé (rotation) ou à la déconnexion</summary>
    public DateTime? RevokedAt { get; set; }

    public virtual Employe? Employe { get; set; }
}
