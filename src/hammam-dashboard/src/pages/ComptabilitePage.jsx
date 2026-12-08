import { useState, useEffect, useRef } from 'react';
import {
  Calculator,
  Building2,
  Calendar,
  TrendingUp,
  TrendingDown,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Save,
  Eye,
  Receipt,
  Download,
  FileSpreadsheet,
  User,
  CalendarRange
} from 'lucide-react';
import api from '../services/api';
import * as XLSX from 'xlsx';

export default function ComptabilitePage() {
  const [hammams, setHammams] = useState([]);
  const [selectedHammam, setSelectedHammam] = useState('');
  const [employes, setEmployes] = useState([]);
  const [selectedEmploye, setSelectedEmploye] = useState('');

  const getTodayDate = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };

  const [dateDebut, setDateDebut] = useState(getTodayDate());
  const [dateFin, setDateFin] = useState(getTodayDate());
  const [resumeData, setResumeData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inlineEdit, setInlineEdit] = useState(null);
  const [expandedJour, setExpandedJour] = useState(null);
  const [jourDetail, setJourDetail] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [activePeriod, setActivePeriod] = useState('today');
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [exportYear, setExportYear] = useState(new Date().getFullYear());
  const [exportingYear, setExportingYear] = useState(false);

  // Changement de hammam / employé / période : on ferme toute saisie en cours (sinon elle restait
  // ouverte sur la ligne de l'ancien filtre) puis on se place sur la première ligne à saisir.
  const autoFocusFirstRef = useRef(false);
  // Évite qu'une réponse lente d'un ancien filtre écrase celle du filtre actuel
  const resumeRequestRef = useRef(0);

  useEffect(() => { fetchHammams(); }, []);
  useEffect(() => { if (selectedHammam) { fetchEmployes(); setSelectedEmploye(''); } }, [selectedHammam]);
  useEffect(() => {
    setInlineEdit(null);
    if (selectedHammam) {
      autoFocusFirstRef.current = true;
      fetchResume();
    }
  }, [selectedHammam, dateDebut, dateFin, selectedEmploye]);

  const fetchHammams = async () => {
    try {
      const response = await api.get('/hammams');
      setHammams(response.data);
      if (response.data.length > 0) setSelectedHammam(response.data[0].id);
    } catch (error) {
      console.error('Erreur chargement hammams:', error);
    }
  };

  const fetchEmployes = async () => {
    try {
      const response = await api.get('/employes');
      const filtered = response.data.filter(e => e.hammamId === selectedHammam && e.isActif);
      setEmployes(filtered);
    } catch (error) {
      console.error('Erreur chargement employés:', error);
    }
  };

  const fetchResume = async () => {
    if (!selectedHammam) return;
    const requestId = ++resumeRequestRef.current;
    setLoading(true);
    try {
      const params = { hammamId: selectedHammam, dateDebut, dateFin };
      if (selectedEmploye) params.employeId = selectedEmploye;
      const response = await api.get('/comptabilite/resume', {
        params
      });
      if (requestId !== resumeRequestRef.current) return; // réponse d'un ancien filtre : ignorée
      setResumeData(response.data);

      if (autoFocusFirstRef.current) {
        autoFocusFirstRef.current = false;
        // Saisie possible seulement avec un employé : curseur sur la PREMIÈRE ligne du tableau
        if (selectedEmploye) {
          const jours = response.data?.jours || [];
          if (jours.length > 0) startInlineEdit(jours[0], 0);
        }
      }
    } catch (error) {
      console.error('Erreur chargement résumé:', error);
    } finally {
      if (requestId === resumeRequestRef.current) setLoading(false);
    }
  };

  const startInlineEdit = (jour, index) => {
    setInlineEdit({
      date: jour.date,
      value: jour.montantRemis?.toString() || '',
      commentaire: jour.commentaire || '',
      montantTheorique: jour.montantTheorique,
      versementId: jour.versementId || null,
      index
    });
  };

  const openRow = (index) => {
    const jours = resumeData?.jours || [];
    if (index >= 0 && index < jours.length) startInlineEdit(jours[index], index);
    else setInlineEdit(null);
  };

  const saveInlineEdit = async (goToNext = false) => {
    if (!inlineEdit) return;
    const currentIndex = inlineEdit.index;
    const raw = String(inlineEdit.value ?? '').trim().replace(',', '.');

    // Case vide : si un remis existait, il est effacé (la ligne revient à « Saisir... ») ;
    // sinon on passe simplement à la ligne suivante. Aucune valeur n'est obligatoire.
    if (raw === '') {
      if (inlineEdit.versementId) {
        setSaving(true);
        try {
          await api.delete(`/comptabilite/versement/${inlineEdit.versementId}`);
          await fetchResume();
        } catch (error) {
          console.error('Erreur effacement remis:', error);
          alert("Erreur lors de l'effacement du remis");
          setSaving(false);
          return;
        }
        setSaving(false);
      }
      if (goToNext) openRow(currentIndex + 1); else setInlineEdit(null);
      return;
    }

    if (Number.isNaN(parseFloat(raw))) { alert('Montant invalide'); return; }
    if (!selectedEmploye) {
      alert("Veuillez sélectionner un employé avant de saisir le remis. Le calcul de l'écart est par employé.");
      return;
    }
    setSaving(true);
    try {
      await api.post('/comptabilite/versement', {
        hammamId: selectedHammam,
        employeId: selectedEmploye,
        date: inlineEdit.date,
        montantRemis: parseFloat(raw),
        commentaire: inlineEdit.commentaire || null
      });
      setInlineEdit(null);
      await fetchResume();

      if (goToNext && resumeData?.jours && currentIndex + 1 < resumeData.jours.length) {
        const nextJour = resumeData.jours[currentIndex + 1];
        setTimeout(() => startInlineEdit(nextJour, currentIndex + 1), 100);
      }
    } catch (error) {
      console.error('Erreur sauvegarde:', error);
      alert('Erreur lors de la sauvegarde');
    }
    setSaving(false);
  };

  // Annule un remis déjà enregistré : la ligne revient à « Saisir... » (En attente)
  const annulerRemis = async (jour) => {
    if (!jour.versementId) return;
    if (!window.confirm(`Annuler le remis de ${formatMoney(jour.montantRemis)} du ${formatDate(jour.date)} ?`)) return;
    setSaving(true);
    try {
      await api.delete(`/comptabilite/versement/${jour.versementId}`);
      setInlineEdit(null);
      await fetchResume();
    } catch (error) {
      console.error('Erreur annulation remis:', error);
      alert("Erreur lors de l'annulation du remis");
    }
    setSaving(false);
  };

  // Passer à une autre ligne SANS enregistrer (la ligne quittée reste telle quelle)
  const moveInlineEdit = (delta) => {
    if (!inlineEdit || !resumeData?.jours) return;
    const target = inlineEdit.index + delta;
    if (target < 0 || target >= resumeData.jours.length) { setInlineEdit(null); return; }
    startInlineEdit(resumeData.jours[target], target);
  };

  const onInlineKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // Valide et passe à la ligne suivante ; case vide = efface le remis existant ou passe
      saveInlineEdit(true);
    } else if (e.key === 'Escape') {
      setInlineEdit(null);
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault(); // sinon la flèche change la valeur du champ nombre
      moveInlineEdit(1);
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      moveInlineEdit(-1);
    }
  };

  const viewJourDetail = async (date) => {
    try {
      const params = { hammamId: selectedHammam, date };
      if (selectedEmploye) params.employeId = selectedEmploye;
      const response = await api.get('/comptabilite/jour-detail', { params });
      setJourDetail(response.data);
      setShowDetailModal(true);
    } catch (error) {
      console.error('Erreur:', error);
    }
  };

  const setQuickPeriod = (period) => {
    setActivePeriod(period);
    const now = new Date();
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    switch (period) {
      case 'today':
        setDateDebut(fmt(now)); setDateFin(fmt(now)); return;
      case 'yesterday': {
        const d = new Date(now); d.setDate(d.getDate() - 1);
        setDateDebut(fmt(d)); setDateFin(fmt(d)); return;
      }
      case 'week': {
        const d = new Date(now); d.setDate(d.getDate() - 7);
        setDateDebut(fmt(d)); setDateFin(fmt(now)); return;
      }
      case 'month': {
        const d = new Date(now.getFullYear(), now.getMonth(), 1);
        setDateDebut(fmt(d)); setDateFin(fmt(now)); return;
      }
    }
  };

  const formatDate = (dateStr) => new Date(dateStr).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const formatMoney = (amount) => `${amount?.toFixed(2) || '0.00'} DH`;

  const getSelectedEmployeName = () => {
    if (!selectedEmploye) return 'Tous les employés';
    const e = employes.find(emp => emp.id === selectedEmploye);
    return e ? `${e.prenom} ${e.nom}` : '';
  };

  const exportToCSV = () => {
    if (!resumeData?.jours?.length) { alert('Aucune donnée à exporter'); return; }
    const hammamName = hammams.find(h => h.id === selectedHammam)?.nom || 'hammam';
    const employeName = getSelectedEmployeName();
    const sep = ';';
    const headers = ['Date', 'Employé', 'Tickets', 'Théorique (DH)', 'Remis (DH)', 'Écart (DH)', 'Status'];
    const rows = resumeData.jours.map(j => [
      formatDate(j.date),
      employeName,
      j.nombreTickets,
      j.montantTheorique?.toFixed(2) || '0.00',
      j.montantRemis !== null && j.montantRemis !== undefined ? j.montantRemis.toFixed(2) : 'Non saisi',
      j.ecart !== null && j.ecart !== undefined ? j.ecart.toFixed(2) : 'N/A',
      j.estValide ? (j.ecart >= 0 ? 'OK' : 'Déficit') : 'En attente'
    ]);
    rows.push([
      'TOTAL', employeName, resumeData.totalTickets,
      resumeData.totalTheorique?.toFixed(2) || '0.00',
      resumeData.totalRemis?.toFixed(2) || '0.00',
      resumeData.totalEcart?.toFixed(2) || '0.00',
      ''
    ]);
    const csvLines = [headers.join(sep), ...rows.map(r => r.join(sep))];
    const csv = csvLines.join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const employeSuffix = selectedEmploye ? `_${employeName.replace(/\s+/g, '_')}` : '';
    link.download = `comptabilite_${hammamName.replace(/\s+/g, '_')}${employeSuffix}_${dateDebut}_${dateFin}.csv`;
    link.style.visibility = 'hidden';
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
  };

  const exportToExcel = () => {
    if (!resumeData?.jours?.length) { alert('Aucune donnée à exporter'); return; }
    const employeName = getSelectedEmployeName();
    const data = resumeData.jours.map(j => ({
      'Date': j.date, 'Employé': employeName, 'Tickets': j.nombreTickets, 'Théorique (DH)': j.montantTheorique || 0,
      'Remis (DH)': j.montantRemis ?? 'Non saisi', 'Écart (DH)': j.ecart ?? 'N/A',
      'Status': j.estValide ? (j.ecart >= 0 ? 'OK' : 'Déficit') : 'En attente'
    }));
    data.push({ 'Date': 'TOTAL', 'Employé': employeName, 'Tickets': resumeData.totalTickets, 'Théorique (DH)': resumeData.totalTheorique, 'Remis (DH)': resumeData.totalRemis, 'Écart (DH)': resumeData.totalEcart, 'Status': '' });
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [{ wch: 20 }, { wch: 22 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Comptabilité');
    const hammamName = hammams.find(h => h.id === selectedHammam)?.nom || 'hammam';
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    const employeSuffix = selectedEmploye ? `_${employeName.replace(/\s+/g, '_')}` : '';
    link.download = `comptabilite_${hammamName.replace(/\s+/g, '_')}${employeSuffix}_${dateDebut}_${dateFin}.xlsx`;
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
  };

  // ═══════════ Bilan annuel : par mois, une ligne par employé + total du mois ═══════════
  const buildBilanAnnuel = async () => {
    const year = Number(exportYear);
    const dateDebutAn = `${year}-01-01`;
    const dateFinAn = `${year}-12-31`;

    // Tous les employés du hammam (actifs ou non : un ancien employé a pu travailler cette année)
    const empResponse = await api.get('/employes');
    const employesHammam = empResponse.data.filter(e => e.hammamId === selectedHammam);

    const fetchAn = (employeId) => api.get('/comptabilite/resume', {
      params: { hammamId: selectedHammam, dateDebut: dateDebutAn, dateFin: dateFinAn, ...(employeId ? { employeId } : {}) }
    }).then(r => r.data);

    const [global, ...parEmploye] = await Promise.all([fetchAn(null), ...employesHammam.map(e => fetchAn(e.id))]);

    const parMois = (resume) => {
      const mois = Array.from({ length: 12 }, () => ({ jours: 0, tickets: 0, theorique: 0, remis: 0 }));
      (resume?.jours || []).forEach(j => {
        // Lecture directe "AAAA-MM-JJ" : pas de décalage de fuseau horaire sur le 1er du mois
        const [a, mm] = String(j.date).slice(0, 10).split('-').map(Number);
        if (a !== year) return;
        const m = mois[mm - 1];
        if (j.nombreTickets > 0) m.jours += 1;
        m.tickets += j.nombreTickets || 0;
        m.theorique += j.montantTheorique || 0;
        m.remis += j.montantRemis || 0;
      });
      return mois;
    };

    const moisGlobal = parMois(global);
    const employesMois = employesHammam
      .map((e, i) => ({ nom: `${e.prenom} ${e.nom}`.trim(), mois: parMois(parEmploye[i]) }))
      .filter(e => e.mois.some(m => m.tickets > 0 || m.remis > 0));

    const nomMois = (i) => new Date(Date.UTC(year, i, 1)).toLocaleDateString('fr-FR', { month: 'long', timeZone: 'UTC' });
    const ligne = (mois, employe, m) => ({
      'Mois': mois, 'Employé': employe, 'Jours travaillés': m.jours, 'Tickets': m.tickets,
      'Théorique (DH)': +m.theorique.toFixed(2), 'Remis (DH)': +m.remis.toFixed(2), 'Écart (DH)': +(m.remis - m.theorique).toFixed(2)
    });

    const zero = () => ({ jours: 0, tickets: 0, theorique: 0, remis: 0 });
    const add = (a, m) => ({ jours: a.jours + m.jours, tickets: a.tickets + m.tickets, theorique: a.theorique + m.theorique, remis: a.remis + m.remis });
    const somme = (mois) => mois.reduce(add, zero());
    const actif = (m) => m.tickets > 0 || m.remis > 0;
    const NON_ATTRIBUE = 'Non attribué (ancien employé)';

    // Chaque mois : une ligne par employé, puis TOTAL DU MOIS = somme des employés (A + B).
    // Si le hammam a des tickets d'un employé qui n'existe plus, ils apparaissent sur une ligne
    // « Non attribué » pour que le total reste exact.
    const lignes = [];
    const nonAttribueParMois = Array.from({ length: 12 }, zero);
    moisGlobal.forEach((g, i) => {
      if (!actif(g)) return; // mois sans activité
      const libelle = nomMois(i).charAt(0).toUpperCase() + nomMois(i).slice(1);
      let total = zero();
      employesMois.forEach(e => {
        if (actif(e.mois[i])) { lignes.push(ligne(libelle, e.nom, e.mois[i])); total = add(total, e.mois[i]); }
      });
      const reste = { jours: 0, tickets: g.tickets - total.tickets, theorique: g.theorique - total.theorique, remis: g.remis - total.remis };
      if (reste.tickets !== 0 || Math.abs(reste.theorique) > 0.005 || Math.abs(reste.remis) > 0.005) {
        lignes.push(ligne(libelle, NON_ATTRIBUE, reste));
        total = add(total, reste);
        nonAttribueParMois[i] = reste;
      }
      total.jours = g.jours; // jours d'ouverture du hammam (pas la somme : A et B peuvent travailler le même jour)
      lignes.push(ligne(libelle, `TOTAL ${libelle.toUpperCase()}`, total));
      lignes.push({});
    });

    // Récapitulatif de l'année : total de chaque employé, puis TOTAL GÉNÉRAL = A + B
    lignes.push({ 'Mois': `RÉCAPITULATIF ${year}` });
    let general = zero();
    employesMois.forEach(e => {
      const t = somme(e.mois);
      lignes.push(ligne(`Année ${year}`, `Total ${e.nom}`, t));
      general = add(general, t);
    });
    const nonAttribueAnnee = somme(nonAttribueParMois);
    if (actif(nonAttribueAnnee)) {
      lignes.push(ligne(`Année ${year}`, NON_ATTRIBUE, nonAttribueAnnee));
      general = add(general, nonAttribueAnnee);
    }
    general.jours = somme(moisGlobal).jours;
    lignes.push(ligne(`Année ${year}`, 'TOTAL GÉNÉRAL', general));

    const hammamName = hammams.find(h => h.id === selectedHammam)?.nom || 'hammam';
    return { lignes, hammamName, year, hasData: actif(general) };
  };

  const COLONNES_BILAN = ['Mois', 'Employé', 'Jours travaillés', 'Tickets', 'Théorique (DH)', 'Remis (DH)', 'Écart (DH)'];

  const exportBilanAnnuel = async (format) => {
    if (!selectedHammam) return;
    setExportingYear(true);
    try {
      const { lignes, hammamName, year, hasData } = await buildBilanAnnuel();
      if (!hasData) { alert(`Aucune donnée pour ${year}`); return; }
      const fileBase = `bilan_${hammamName.replace(/\s+/g, '_')}_${year}`;
      let blob, fileName;

      if (format === 'csv') {
        const sep = ';';
        const fmt = (v) => typeof v === 'number' ? String(v).replace('.', ',') : (v ?? '');
        const csv = [`Bilan ${year} - ${hammamName}`, COLONNES_BILAN.join(sep),
          ...lignes.map(l => COLONNES_BILAN.map(c => fmt(l[c])).join(sep))].join('\n');
        blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
        fileName = `${fileBase}.csv`;
      } else {
        const ws = XLSX.utils.json_to_sheet(lignes, { header: COLONNES_BILAN, origin: 'A3' });
        XLSX.utils.sheet_add_aoa(ws, [[`Bilan ${year} - ${hammamName}`]], { origin: 'A1' });
        ws['!cols'] = [{ wch: 14 }, { wch: 24 }, { wch: 16 }, { wch: 10 }, { wch: 15 }, { wch: 15 }, { wch: 15 }];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, `Bilan ${year}`);
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        fileName = `${fileBase}.xlsx`;
      }

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = fileName;
      document.body.appendChild(link); link.click(); document.body.removeChild(link);
      setShowExportMenu(false);
    } catch (error) {
      console.error('Erreur export bilan annuel:', error);
      alert("Erreur lors de l'export du bilan annuel");
    } finally {
      setExportingYear(false);
    }
  };

  const anneesDisponibles = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-3">
            <Calculator className="w-8 h-8 text-emerald-500" />
            Comptabilité Journalière
          </h1>
          <p className="text-slate-400 mt-1">Suivi des recettes et versements par jour</p>
        </div>
        {/* Export */}
        <div className="relative">
          <button onClick={() => setShowExportMenu(!showExportMenu)} disabled={!selectedHammam || loading}
            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-600 disabled:cursor-not-allowed text-white rounded-lg font-medium transition-colors">
            <Download className="w-5 h-5" /> Exporter <ChevronDown className="w-4 h-4" />
          </button>
          {showExportMenu && (
            <div className="absolute right-0 mt-2 w-72 bg-slate-800 border border-slate-700 rounded-lg shadow-xl z-50">
              <p className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Période affichée</p>
              <button onClick={() => { exportToCSV(); setShowExportMenu(false); }}
                className="w-full flex items-center gap-3 px-4 py-3 text-white hover:bg-slate-700 transition-colors">
                <Download className="w-5 h-5 text-green-400" />
                <div className="text-left"><p className="font-medium">CSV</p><p className="text-xs text-slate-400">Format universel</p></div>
              </button>
              <button onClick={() => { exportToExcel(); setShowExportMenu(false); }}
                className="w-full flex items-center gap-3 px-4 py-3 text-white hover:bg-slate-700 rounded-b-lg transition-colors border-t border-slate-700">
                <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                <div className="text-left"><p className="font-medium">Excel (.xlsx)</p><p className="text-xs text-slate-400">Microsoft Excel</p></div>
              </button>

              {/* Bilan annuel du hammam : par mois et par employé */}
              <div className="border-t border-slate-700 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2 flex items-center gap-2">
                  <CalendarRange className="w-4 h-4" /> Bilan annuel du hammam
                </p>
                <select value={exportYear} onChange={(e) => setExportYear(e.target.value)}
                  className="w-full bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 text-white text-sm mb-2 focus:ring-2 focus:ring-emerald-500">
                  {anneesDisponibles.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
                <div className="flex gap-2">
                  <button onClick={() => exportBilanAnnuel('csv')} disabled={exportingYear}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded-lg text-sm">
                    <Download className="w-4 h-4 text-green-400" /> CSV
                  </button>
                  <button onClick={() => exportBilanAnnuel('xlsx')} disabled={exportingYear}
                    className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white rounded-lg text-sm">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Excel
                  </button>
                </div>
                {exportingYear && <p className="text-xs text-slate-400 mt-2">Préparation du bilan...</p>}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Filtres */}
      <div className="bg-slate-800/50 backdrop-blur-sm rounded-xl p-6 border border-slate-700/50">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">
              <Building2 className="w-4 h-4 inline mr-2" />Hammam
            </label>
            <select value={selectedHammam} onChange={(e) => setSelectedHammam(e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500">
              {hammams.map((h) => <option key={h.id} value={h.id}>{h.nom}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">
              <User className="w-4 h-4 inline mr-2" />Employé
            </label>
            <select value={selectedEmploye} onChange={(e) => setSelectedEmploye(e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500">
              <option value="">Tous les employés</option>
              {employes.map((e) => <option key={e.id} value={e.id}>{e.prenom} {e.nom}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2"><Calendar className="w-4 h-4 inline mr-2" />Du</label>
            <input type="date" value={dateDebut} onChange={(e) => setDateDebut(e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2"><Calendar className="w-4 h-4 inline mr-2" />Au</label>
            <input type="date" value={dateFin} onChange={(e) => setDateFin(e.target.value)}
              className="w-full bg-slate-700 border border-slate-600 rounded-lg px-4 py-2.5 text-white focus:ring-2 focus:ring-emerald-500" />
          </div>
          <div className="flex flex-col justify-end gap-2">
            <div className="flex gap-2">
              <button onClick={() => setQuickPeriod('today')}
                className={`flex-1 px-3 py-1.5 ${activePeriod === 'today' ? 'bg-emerald-600' : 'bg-slate-600 hover:bg-slate-500'} text-white rounded-lg text-sm`}>
                Aujourd'hui
              </button>
              <button onClick={() => setQuickPeriod('yesterday')}
                className={`flex-1 px-3 py-1.5 ${activePeriod === 'yesterday' ? 'bg-emerald-600' : 'bg-slate-600 hover:bg-slate-500'} text-white rounded-lg text-sm`}>
                Hier
              </button>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setQuickPeriod('week')}
                className={`flex-1 px-3 py-1.5 ${activePeriod === 'week' ? 'bg-emerald-600' : 'bg-slate-600 hover:bg-slate-500'} text-white rounded-lg text-sm`}>
                7 jours
              </button>
              <button onClick={() => setQuickPeriod('month')}
                className={`flex-1 px-3 py-1.5 ${activePeriod === 'month' ? 'bg-emerald-600' : 'bg-slate-600 hover:bg-slate-500'} text-white rounded-lg text-sm`}>
                Ce mois
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Totaux */}
      {resumeData && resumeData.jours?.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 text-center">
            <p className="text-3xl font-bold text-white">{resumeData.totalTickets}</p>
            <p className="text-sm text-slate-400 mt-1">Total Tickets</p>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 text-center">
            <p className="text-3xl font-bold text-blue-400">{formatMoney(resumeData.totalTheorique)}</p>
            <p className="text-sm text-slate-400 mt-1">Théorique</p>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 text-center">
            <p className="text-3xl font-bold text-yellow-400">{formatMoney(resumeData.totalRemis)}</p>
            <p className="text-sm text-slate-400 mt-1">Total Remis</p>
          </div>
          <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 text-center">
            <p className={`text-3xl font-bold ${resumeData.totalEcart >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {resumeData.totalEcart >= 0 ? '+' : ''}{formatMoney(resumeData.totalEcart)}
            </p>
            <p className="text-sm text-slate-400 mt-1">Écart Total</p>
          </div>
        </div>
      )}

      {/* Tableau par jour */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-500"></div>
        </div>
      ) : resumeData?.jours?.length > 0 ? (
        <div className="bg-slate-800/50 backdrop-blur-sm rounded-xl border border-slate-700/50 overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-700/50">
              <tr>
                <th className="px-5 py-3 text-left text-sm font-medium text-slate-300">Date</th>
                <th className="px-5 py-3 text-center text-sm font-medium text-slate-300">Tickets</th>
                <th className="px-5 py-3 text-right text-sm font-medium text-slate-300">Théorique</th>
                <th className="px-5 py-3 text-right text-sm font-medium text-slate-300">Remis</th>
                <th className="px-5 py-3 text-right text-sm font-medium text-slate-300">Écart</th>
                <th className="px-5 py-3 text-center text-sm font-medium text-slate-300">Status</th>
                <th className="px-5 py-3 text-center text-sm font-medium text-slate-300">Actions</th>
              </tr>
            </thead>
            <tbody>
              {resumeData.jours.map((jour, idx) => (
                <tr key={idx} className="border-t border-slate-700/30 hover:bg-slate-700/20 transition-colors">
                  {/* Date */}
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-slate-700 rounded-lg flex items-center justify-center">
                        <Calendar className="w-5 h-5 text-emerald-400" />
                      </div>
                      <div>
                        <p className="text-white font-medium">{formatDate(jour.date)}</p>
                        {jour.detailParType?.length > 0 && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            {jour.detailParType.map(t => `${t.nom}: ${t.nombre}`).join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Tickets */}
                  <td className="px-5 py-4 text-center">
                    <span className="text-xl font-bold text-white">{jour.nombreTickets}</span>
                  </td>

                  {/* Théorique */}
                  <td className="px-5 py-4 text-right">
                    <span className="text-lg font-semibold text-blue-400">{formatMoney(jour.montantTheorique)}</span>
                  </td>

                  {/* Remis (éditable) */}
                  <td className="px-5 py-4">
                    {inlineEdit && inlineEdit.date === jour.date ? (
                      <div className="flex items-center gap-2 justify-end">
                        <input type="number" step="0.01" value={inlineEdit.value}
                          onChange={(e) => setInlineEdit({ ...inlineEdit, value: e.target.value })}
                          className="w-28 bg-slate-700 border border-emerald-500 rounded px-2 py-1.5 text-white text-right font-medium focus:ring-2 focus:ring-emerald-500"
                          placeholder="0.00" autoFocus
                          title="Entrée : valider (case vidée = remis effacé) · ↓/Tab : ligne suivante · ↑ : ligne précédente · Échap : fermer"
                          onKeyDown={onInlineKeyDown} />
                        <button onClick={() => saveInlineEdit()} disabled={saving}
                          title={inlineEdit.value === '' && inlineEdit.versementId ? 'Effacer le remis' : 'Valider'}
                          className="p-1.5 bg-emerald-500 text-white rounded hover:bg-emerald-600 disabled:opacity-50">
                          <Check className="w-4 h-4" />
                        </button>
                        <button onClick={() => setInlineEdit(null)} title="Annuler la saisie"
                          className="p-1.5 bg-red-500 text-white rounded hover:bg-red-600">
                          <X className="w-4 h-4" />
                        </button>
                        <button onClick={() => moveInlineEdit(1)} title="Passer à la ligne suivante sans saisir"
                          className="p-1.5 bg-slate-600 text-white rounded hover:bg-slate-500">
                          <ChevronDown className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div
                        className={`text-right rounded px-2 py-1 -mr-2 ${
                          selectedEmploye
                            ? 'cursor-pointer hover:bg-slate-600/50'
                            : 'cursor-not-allowed opacity-60'
                        }`}
                        onClick={() => selectedEmploye && startInlineEdit(jour, idx)}
                        title={!selectedEmploye ? "Sélectionnez un employé pour saisir son remis" : ""}>
                        {jour.montantRemis !== null && jour.montantRemis !== undefined ? (
                          <span className="inline-flex items-center gap-2 justify-end">
                            <span className="text-lg font-semibold text-yellow-400">{formatMoney(jour.montantRemis)}</span>
                            {selectedEmploye && jour.versementId && (
                              <button onClick={(e) => { e.stopPropagation(); annulerRemis(jour); }} disabled={saving}
                                title="Annuler ce remis (revient à « Saisir... »)"
                                className="p-1 bg-red-500/20 text-red-400 rounded hover:bg-red-500 hover:text-white disabled:opacity-50">
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </span>
                        ) : selectedEmploye ? (
                          <span className="text-emerald-400 underline italic">Saisir...</span>
                        ) : (
                          <span className="text-slate-500 italic text-sm">Choisir employé</span>
                        )}
                      </div>
                    )}
                  </td>

                  {/* Écart */}
                  <td className="px-5 py-4 text-right">
                    {jour.ecart !== null && jour.ecart !== undefined ? (
                      <span className={`text-lg font-bold ${jour.ecart >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {jour.ecart >= 0 ? '+' : ''}{formatMoney(jour.ecart)}
                      </span>
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                  </td>

                  {/* Status */}
                  <td className="px-5 py-4 text-center">
                    {jour.estValide ? (
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium ${
                        jour.ecart >= 0 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                        {jour.ecart >= 0 ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                        {jour.ecart >= 0 ? 'OK' : 'Déficit'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-orange-500/20 text-orange-400">
                        En attente
                      </span>
                    )}
                  </td>

                  {/* Actions */}
                  <td className="px-5 py-4 text-center">
                    <button onClick={() => viewJourDetail(jour.date)}
                      className="p-2 bg-blue-500/20 text-blue-400 rounded-lg hover:bg-blue-500/30" title="Voir détails">
                      <Eye className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>

            {/* Footer totals */}
            <tfoot className="bg-slate-700/30 border-t-2 border-slate-600">
              <tr>
                <td className="px-5 py-3 text-white font-bold">TOTAL</td>
                <td className="px-5 py-3 text-center text-xl font-bold text-white">{resumeData.totalTickets}</td>
                <td className="px-5 py-3 text-right text-lg font-bold text-blue-400">{formatMoney(resumeData.totalTheorique)}</td>
                <td className="px-5 py-3 text-right text-lg font-bold text-yellow-400">{formatMoney(resumeData.totalRemis)}</td>
                <td className="px-5 py-3 text-right">
                  <span className={`text-lg font-bold ${resumeData.totalEcart >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {resumeData.totalEcart >= 0 ? '+' : ''}{formatMoney(resumeData.totalEcart)}
                  </span>
                </td>
                <td className="px-5 py-3"></td>
                <td className="px-5 py-3"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="bg-slate-800/50 rounded-xl p-12 text-center border border-slate-700/50">
          <Calculator className="w-16 h-16 text-slate-600 mx-auto mb-4" />
          <p className="text-slate-400">Aucune donnée pour cette période</p>
          <p className="text-slate-500 text-sm mt-2">Sélectionnez un hammam et une période</p>
        </div>
      )}

      {/* Modal détail jour */}
      {showDetailModal && jourDetail && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-slate-800 rounded-xl p-6 w-full max-w-2xl border border-slate-700 max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-bold text-white">
                Détail du {formatDate(jourDetail.date)}
              </h3>
              <button onClick={() => setShowDetailModal(false)} className="p-1 hover:bg-slate-700 rounded">
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="bg-slate-700/50 rounded-lg p-4 mb-4">
              <p className="text-slate-400">Hammam</p>
              <p className="text-white font-medium">{jourDetail.hammamNom}</p>
            </div>

            <h4 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
              <Receipt className="w-5 h-5" />
              Tickets vendus ({jourDetail.nombreTickets})
            </h4>

            <div className="bg-slate-700/30 rounded-lg overflow-hidden mb-4">
              <table className="w-full">
                <thead className="bg-slate-700/50">
                  <tr>
                    <th className="px-4 py-2 text-left text-sm text-slate-300">Heure</th>
                    <th className="px-4 py-2 text-left text-sm text-slate-300">Type</th>
                    <th className="px-4 py-2 text-left text-sm text-slate-300">Employé</th>
                    <th className="px-4 py-2 text-right text-sm text-slate-300">Prix</th>
                  </tr>
                </thead>
                <tbody>
                  {jourDetail.tickets.map((ticket, i) => (
                    <tr key={i} className="border-t border-slate-700/30">
                      <td className="px-4 py-2 text-slate-300">
                        {new Date(ticket.heure).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="px-4 py-2 text-white font-medium">{ticket.typeTicket}</td>
                      <td className="px-4 py-2 text-slate-300">{ticket.employe}</td>
                      <td className="px-4 py-2 text-right text-emerald-400">{formatMoney(ticket.prix)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-700/50">
                  <tr>
                    <td colSpan={3} className="px-4 py-2 text-right font-bold text-white">Total</td>
                    <td className="px-4 py-2 text-right font-bold text-blue-400">{formatMoney(jourDetail.montantTheorique)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {jourDetail.estValide && (
              <div className={`rounded-lg p-4 ${jourDetail.ecart >= 0 ? 'bg-emerald-500/20' : 'bg-red-500/20'}`}>
                <div className="flex justify-between items-center">
                  <div>
                    <p className={jourDetail.ecart >= 0 ? 'text-emerald-300' : 'text-red-300'}>Versement enregistré</p>
                    <p className="text-white">Montant remis: <span className="font-bold">{formatMoney(jourDetail.montantRemis)}</span></p>
                  </div>
                  <div className="text-right">
                    <p className={jourDetail.ecart >= 0 ? 'text-emerald-300' : 'text-red-300'}>Écart</p>
                    <p className={`text-2xl font-bold ${jourDetail.ecart >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {jourDetail.ecart >= 0 ? '+' : ''}{formatMoney(jourDetail.ecart)}
                    </p>
                  </div>
                </div>
                {jourDetail.commentaire && (
                  <p className="text-slate-300 mt-2 text-sm">💬 {jourDetail.commentaire}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
