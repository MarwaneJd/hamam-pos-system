using System;
using System.Drawing;
using System.Drawing.Printing;
using System.IO;
using System.Text;
using Serilog;

namespace HammamDesktop.Services;

/// <summary>
/// Service d'impression de tickets pour imprimante thermique 58mm
/// </summary>
public interface IPrintService
{
    /// <summary>
    /// Imprimer un ticket de vente
    /// </summary>
    Task PrintTicketAsync(TicketPrintData ticketData);
    
    /// <summary>
    /// Imprimer un ticket de clôture (fin de journée)
    /// </summary>
    Task PrintClotureTicketAsync(ClotureTicketData clotureData);
    
    /// <summary>
    /// Vérifier si une imprimante est disponible
    /// </summary>
    bool IsPrinterAvailable();
    
    /// <summary>
    /// Obtenir le nom de l'imprimante par défaut
    /// </summary>
    string? GetDefaultPrinter();
}

/// <summary>
/// Données pour l'impression du ticket
/// </summary>
public class TicketPrintData
{
    public string HammamNom { get; set; } = "";
    public string HammamNomArabe { get; set; } = "";
    public string TicketNumber { get; set; } = "";
    public string TypeTicket { get; set; } = "";
    public decimal Prix { get; set; }
    public DateTime DateHeure { get; set; }
    public string EmployeNom { get; set; } = "";
    public string? Couleur { get; set; }
    public string? TypeTicketImagePath { get; set; }
}

/// <summary>
/// Données pour le ticket de clôture
/// </summary>
public class ClotureTicketData
{
    public string HammamNomArabe { get; set; } = "";
    public string HammamNom { get; set; } = "";
    public string CaissierNom { get; set; } = "";
    public DateTime DateHeure { get; set; }
}

/// <summary>
/// Implémentation du service d'impression thermique 58mm
/// </summary>
public class PrintService : IPrintService
{
    // Largeur de papier 58mm = environ 48mm zone imprimable = ~32 caractères
    private const int TICKET_WIDTH_CHARS = 32;
    private const float PAPER_WIDTH_MM = 58f;
    private const float PRINTABLE_WIDTH_MM = 48f;
    
    private TicketPrintData? _currentTicket;
    private ClotureTicketData? _currentCloture;

    public bool IsPrinterAvailable()
    {
        try
        {
            return PrinterSettings.InstalledPrinters.Count > 0;
        }
        catch
        {
            return false;
        }
    }

    public string? GetDefaultPrinter()
    {
        try
        {
            var settings = new PrinterSettings();
            return settings.PrinterName;
        }
        catch
        {
            return null;
        }
    }

    public Task PrintTicketAsync(TicketPrintData ticketData)
    {
        return Task.Run(() =>
        {
            try
            {
                _currentTicket = ticketData;

                var printDoc = new PrintDocument();
                printDoc.PrintPage += PrintDocument_PrintPage;
                
                // Configuration pour imprimante thermique 58mm
                printDoc.DefaultPageSettings.PaperSize = new PaperSize("Thermal58", 
                    (int)(PAPER_WIDTH_MM * 3.937), // Conversion mm en 1/100 pouces
                    (int)(180 * 3.937)); // Hauteur ~180mm
                
                printDoc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);

                printDoc.Print();

                Log.Information("Ticket imprimé: #{TicketNumber} - {Type} - {Prix} DH",
                    ticketData.TicketNumber, ticketData.TypeTicket, ticketData.Prix);
            }
            catch (Exception ex)
            {
                Log.Error(ex, "Erreur lors de l'impression du ticket");
            }
        });
    }

    /// <summary>
    /// Police du nom du hammam : même police et même taille si le nom tient sur une ligne dans la zone
    /// réellement imprimable (48 mm), sinon taille réduite par pas de 0,5 pt jusqu'à ce qu'il tienne.
    /// </summary>
    private static Font FitToPrintableWidth(Graphics g, string text, Font baseFont, float drawWidth)
    {
        const float minSize = 10f;
        var maxWidth = Math.Min(drawWidth, PRINTABLE_WIDTH_MM * 3.937f);
        var font = new Font(baseFont.FontFamily, baseFont.Size, baseFont.Style);

        while (font.Size > minSize && g.MeasureString(text, font).Width > maxWidth)
        {
            var smaller = new Font(baseFont.FontFamily, font.Size - 0.5f, baseFont.Style);
            font.Dispose();
            font = smaller;
        }

        return font;
    }

    /// <summary>
    /// Trouve la meilleure police disponible pour l'arabe
    /// </summary>
    private static string GetArabicFontFamily()
    {
        // Polices classées par qualité de rendu arabe
        string[] candidates = { "Arabic Typesetting", "Sakkal Majalla", "Traditional Arabic", "Simplified Arabic", "Segoe UI" };
        var installed = new System.Drawing.Text.InstalledFontCollection();
        var familyNames = new HashSet<string>(installed.Families.Select(f => f.Name), StringComparer.OrdinalIgnoreCase);
        foreach (var name in candidates)
        {
            if (familyNames.Contains(name)) return name;
        }
        return "Segoe UI";
    }

    private void PrintDocument_PrintPage(object sender, PrintPageEventArgs e)
    {
        if (_currentTicket == null || e.Graphics == null) return;

        var g = e.Graphics;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
        
        var arabicFamily = GetArabicFontFamily();
        
        // Segoe UI rend l'arabe plus petit que les polices arabes spécialisées
        // On compense en augmentant la taille si c'est Segoe UI
        bool isSegoeUI = arabicFamily.Equals("Segoe UI", StringComparison.OrdinalIgnoreCase);
        float arabicTitleSize = isSegoeUI ? 25f : 21f;    // Nom du hammam — GROS
        float arabicTypeSize = isSegoeUI ? 19f : 16f;     // Type de ticket — GROS
        float arabicSmallSize = isSegoeUI ? 11f : 10f;    // Merci en arabe

        Log.Information("Police arabe détectée: {Font}, isSegoeUI: {IsSegoe}", arabicFamily, isSegoeUI);

        // Polices
        var fontNormal = new Font("Segoe UI", 9, FontStyle.Regular);
        var fontPrixLabel = new Font("Segoe UI", 12, FontStyle.Bold);
        var fontPrixValue = new Font("Segoe UI", 16, FontStyle.Bold);
        var fontSmall = new Font("Segoe UI", 8, FontStyle.Regular);
        var fontArabicTitle = new Font(arabicFamily, arabicTitleSize, FontStyle.Bold);
        var fontArabicType = new Font(arabicFamily, arabicTypeSize, FontStyle.Bold);
        var fontArabicSmall = new Font(arabicFamily, arabicSmallSize, FontStyle.Regular);

        // ═══════════════════════════════════════
        // CENTRAGE : marges symétriques pour la zone imprimable
        // ═══════════════════════════════════════
        float paperWidth = PAPER_WIDTH_MM * 3.937f;
        float margin = 8f;     // Marges symétriques — même approche que le ticket clôture
        float x = margin;
        float y = 6;
        float width = paperWidth - (margin * 2);

        var brush = Brushes.Black;
        var centerFormat = new StringFormat { Alignment = StringAlignment.Center };

        // Nom du hammam en arabe (avec fallback)
        var hammamArabe = !string.IsNullOrEmpty(_currentTicket.HammamNomArabe) 
            ? _currentTicket.HammamNomArabe 
            : _currentTicket.HammamNom;

        // ═══════════════════════════════════════
        // LOGO DU PRODUIT (centré en haut)
        // ═══════════════════════════════════════
        if (!string.IsNullOrEmpty(_currentTicket.TypeTicketImagePath) && File.Exists(_currentTicket.TypeTicketImagePath))
        {
            try
            {
                using var logo = Image.FromFile(_currentTicket.TypeTicketImagePath);
                float targetHeight = 95f;
                float scale = targetHeight / logo.Height;
                float scaledWidth = logo.Width * scale;
                float scaledHeight = targetHeight;
                float logoX = x + (width - scaledWidth) / 2; // Centrer l'image dans la zone imprimable
                g.DrawImage(logo, logoX, y, scaledWidth, scaledHeight);
                y += scaledHeight + 5;
            }
            catch (Exception ex)
            {
                Log.Warning(ex, "Impossible de charger le logo du ticket: {Path}", _currentTicket.TypeTicketImagePath);
            }
        }

        // ═══════════════════════════════════════
        // NOM DU HAMMAM EN ARABE (gros, centré)
        // ═══════════════════════════════════════
        // Nom long : taille réduite juste assez pour tenir sur une ligne (sinon les dernières lettres disparaissaient)
        using var fontHammam = FitToPrintableWidth(g, hammamArabe, fontArabicTitle, width);
        var arabicSize = g.MeasureString(hammamArabe, fontHammam);
        g.DrawString(hammamArabe, fontHammam, brush, 
            new RectangleF(x, y, width, arabicSize.Height + 6), centerFormat);
        y += arabicSize.Height + 3;

        // ═══════════════════════════════════════
        // TYPE DE TICKET (centré, sous le nom — plus gros)
        // ═══════════════════════════════════════
        var typeName = _currentTicket.TypeTicket;
        var typeSize = g.MeasureString(typeName, fontArabicType);
        g.DrawString(typeName, fontArabicType, brush,
            new RectangleF(x, y, width, typeSize.Height + 6), centerFormat);
        y += typeSize.Height + 8;

        // ═══════════════════════════════════════
        // N°Ticket : XXXXXXXX (label français, centré)
        // ═══════════════════════════════════════
        var ticketLine = $"N°Ticket  {_currentTicket.TicketNumber}";
        g.DrawString(ticketLine, fontNormal, brush,
            new RectangleF(x, y, width, 18), centerFormat);
        y += 22;

        // ═══════════════════════════════════════
        // PRIX : XX,XX (label français, gros, centré)
        // ═══════════════════════════════════════
        var priceFormatted = _currentTicket.Prix.ToString("F2").Replace('.', ',');
        var priceLine = $"PRIX :   {priceFormatted}";
        g.DrawString(priceLine, fontPrixValue, brush,
            new RectangleF(x, y, width, 26), centerFormat);
        y += 30;

        // ═══════════════════════════════════════
        // DATE : JJ/MM/AAAA   HH:MM (centré)
        // ═══════════════════════════════════════
        var dateLine = $"DATE :   {_currentTicket.DateHeure:dd/MM/yyyy}    {_currentTicket.DateHeure:HH:mm}";
        g.DrawString(dateLine, fontNormal, brush,
            new RectangleF(x, y, width, 18), centerFormat);
        y += 22;

        // ═══════════════════════════════════════
        // Caissier : NOM (centré)
        // ═══════════════════════════════════════
        var caissierLine = $"Caissier :  {_currentTicket.EmployeNom.ToUpper()}";
        g.DrawString(caissierLine, fontNormal, brush,
            new RectangleF(x, y, width, 18), centerFormat);
        y += 22;

        // ═══════════════════════════════════════
        // شكرا على زيارتكم (merci, centré en bas)
        // ═══════════════════════════════════════
        var merciArabe = "شكرا على زيارتكم";
        var merciSize = g.MeasureString(merciArabe, fontArabicSmall);
        g.DrawString(merciArabe, fontArabicSmall, brush,
            new RectangleF(x, y, width, merciSize.Height + 4), centerFormat);

        // Libérer les polices
        fontNormal.Dispose();
        fontPrixLabel.Dispose();
        fontPrixValue.Dispose();
        fontSmall.Dispose();
        fontArabicTitle.Dispose();
        fontArabicType.Dispose();
        fontArabicSmall.Dispose();

        e.HasMorePages = false;
    }

    public Task PrintClotureTicketAsync(ClotureTicketData clotureData)
    {
        return Task.Run(() =>
        {
            try
            {
                _currentCloture = clotureData;

                var printDoc = new PrintDocument();
                printDoc.PrintPage += PrintCloture_PrintPage;
                
                // Configuration pour imprimante thermique 58mm
                printDoc.DefaultPageSettings.PaperSize = new PaperSize("Thermal58", 
                    (int)(PAPER_WIDTH_MM * 3.937),
                    (int)(240 * 3.937)); // Hauteur ~240mm (réduit de ~8cm)
                
                printDoc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);

                printDoc.Print();

                Log.Information("Ticket de clôture imprimé - {Caissier} - {Date}",
                    clotureData.CaissierNom, clotureData.DateHeure);
            }
            catch (Exception ex)
            {
                Log.Error(ex, "Erreur lors de l'impression du ticket de clôture");
            }
        });
    }

    private void PrintCloture_PrintPage(object sender, PrintPageEventArgs e)
    {
        if (_currentCloture == null || e.Graphics == null) return;

        var g = e.Graphics;
        g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAlias;
        
        Log.Information("Impression clôture - NomArabe: {NomArabe}", _currentCloture.HammamNomArabe);
        
        // Polices
        var arabicFamily = GetArabicFontFamily();
        var fontArabicTitle = new Font(arabicFamily, 24, FontStyle.Bold);
        var fontArabicName = new Font(arabicFamily, 16, FontStyle.Bold);
        var fontLarge = new Font("Segoe UI", 16, FontStyle.Bold);
        var fontNormal = new Font("Segoe UI", 10, FontStyle.Regular);
        var fontSmall = new Font("Segoe UI", 10, FontStyle.Regular);

        // Centrage amélioré avec marges symétriques
        float paperWidth = PAPER_WIDTH_MM * 3.937f;
        float margin = 8f;
        float x = margin;
        float y = 8;
        float width = paperWidth - (margin * 2);

        var brush = Brushes.Black;
        var centerFormat = new StringFormat { Alignment = StringAlignment.Center };
        // Format RTL pour le texte arabe
        var rtlCenterFormat = new StringFormat { 
            Alignment = StringAlignment.Center,
            FormatFlags = StringFormatFlags.DirectionRightToLeft
        };

        // ═══════════════════════════════════════
        // NOM DU HAMMAM EN ARABE (gros, centré)
        // ═══════════════════════════════════════
        string arabicName = _currentCloture.HammamNomArabe;
        if (string.IsNullOrEmpty(arabicName))
        {
            arabicName = _currentCloture.HammamNom;
        }
        
        using var fontHammam = FitToPrintableWidth(g, arabicName, fontArabicTitle, width);
        var arabicSize = g.MeasureString(arabicName, fontHammam);
        float arabicX = x + (width - arabicSize.Width) / 2;
        g.DrawString(arabicName, fontHammam, brush, 
            new RectangleF(x, y, width, arabicSize.Height + 4), rtlCenterFormat);
        y += arabicSize.Height + 5;

        // Ligne de séparation
        using var pen = new Pen(Color.Black, 1.5f);
        float lineMargin = 4f;
        g.DrawLine(pen, x + lineMargin, y, x + width - lineMargin, y);
        y += 10;

        // ═══════════════════════════════════════
        // CAISSIER (label + nom)
        // ═══════════════════════════════════════
        g.DrawString("Caissier", fontNormal, brush,
            new RectangleF(x, y, width, 20), centerFormat);
        y += 20;

        // Nom du caissier — utiliser la police arabe avec format RTL
        // pour que les caractères arabes se lient correctement
        var caissierNom = _currentCloture.CaissierNom.ToUpper();
        g.DrawString(caissierNom, fontArabicName, brush,
            new RectangleF(x, y, width, 26), rtlCenterFormat);
        y += 28;

        // ═══════════════════════════════════════
        // HEURE (gros, centré)
        // ═══════════════════════════════════════
        g.DrawString($"{_currentCloture.DateHeure:HH:mm}", fontLarge, brush,
            new RectangleF(x, y, width, 26), centerFormat);
        y += 28;

        // ═══════════════════════════════════════
        // DATE (gros, centré)
        // ═══════════════════════════════════════
        g.DrawString($"{_currentCloture.DateHeure:dd/MM/yyyy}", fontLarge, brush,
            new RectangleF(x, y, width, 26), centerFormat);
        y += 30;

        // Ligne de séparation
        g.DrawLine(pen, x + lineMargin, y, x + width - lineMargin, y);
        y += 12;

        // Espace pour écriture manuelle (lignes en pointillés) - réduit à 10 lignes
        for (int i = 0; i < 10; i++)
        {
            g.DrawString("_ _ _ _ _ _ _ _ _ _ _ _ _ _ _", fontSmall, brush,
                new RectangleF(x, y, width, 22), centerFormat);
            y += 25;
        }

        // Libérer les polices
        fontArabicTitle.Dispose();
        fontArabicName.Dispose();
        fontLarge.Dispose();
        fontNormal.Dispose();
        fontSmall.Dispose();

        e.HasMorePages = false;
    }
}
