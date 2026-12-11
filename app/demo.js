/* Dati demo del prototipo: due aziende con impostazioni diverse. Tutto è configurazione. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.TurnoDemo = factory(root.TurnoEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';
  const m = E.toMin;
  const R = (a, b) => [[m(a), m(b)]];
  const everyDay = r => ({ 0: r, 1: r, 2: r, 3: r, 4: r, 5: r, 6: r });
  const noLimits = () => ({
    maxWeeklyMinutes: { enabled: false, value: 2160 }, maxShifts: { enabled: false, value: 6 },
    maxDays: { enabled: false, value: 6 }, maxShiftMinutes: { enabled: false, value: 480 }
  });
  const emp = (id, firstName, lastName, baseStoreId, target, extra) => Object.assign({
    id, firstName, lastName, baseStoreId, role: 'Addetto vendite', active: true,
    profile: { defaultTarget: target, allowedTargets: null, templateIds: null, storeIds: null },
    availability: {}, weeks: {}, limits: noLimits()
  }, extra || {});

  /** Valori predefiniti proposti alla creazione di un'azienda (§0): non costanti del motore. */
  function defaultSettings() {
    return {
      opening: everyDay(R('09:00', '21:00')), allowedTargets: [1440, 1800, 2160], staffPerSlot: 1,
      weekStartDay: 0, allowMultipleOpeningRanges: true, allowOvernightShifts: false
    };
  }
  function defaultTemplates(prefix) {
    return [
      { id: prefix + '-mat', name: 'Mattina', start: m('09:00'), end: m('15:00'), type: 'standard', enabled: true },
      { id: prefix + '-pom', name: 'Pomeriggio', start: m('15:00'), end: m('21:00'), type: 'standard', enabled: true },
      { id: prefix + '-cmp', name: 'Compresenza', start: m('13:00'), end: m('19:00'), type: 'overlap', enabled: true }
    ];
  }

  function build() {
    const a = {
      id: 'az-a', name: 'Bottega Aurora', legalName: 'Bottega Aurora S.r.l.', code: 'AUR', timezone: 'Europe/Rome', status: 'attiva',
      settings: defaultSettings(), templates: defaultTemplates('a').concat([
        { id: 'a-par', name: 'Parziale mattina', start: m('09:00'), end: m('12:00'), type: 'custom', enabled: true, enabledBy: 'Sara Conti (admin)', enabledAt: '2026-12-01' }
      ]),
      stores: [
        { id: 'st-cen', code: 'CEN', name: 'Centro', address: 'Via Roma 12', active: true, opening: { 6: R('09:00', '15:00') },
          exceptions: {}, overlapDays: { 1: true, 5: true }, templateIds: null },
        { id: 'st-sta', code: 'STA', name: 'Stazione', address: 'Piazzale Ovest 3', active: true, opening: { 0: [] },
          exceptions: { '2026-12-17': { ranges: R('09:00', '15:00'), reason: 'Inventario pomeridiano' } }, overlapDays: {}, templateIds: null }
      ],
      employees: [
        emp('e-giu', 'Giulia', 'Rossi', 'st-cen', 1800, { availability: { 2: [] } }),
        emp('e-mar', 'Marco', 'Verdi', 'st-cen', 2160),
        emp('e-ann', 'Anna', 'Neri', 'st-sta', 1440, { availability: { 0: R('09:00', '15:00'), 1: R('09:00', '15:00'), 2: R('09:00', '15:00'), 3: R('09:00', '15:00'), 4: R('09:00', '15:00'), 5: [], 6: [] } }),
        emp('e-luc', 'Luca', 'Bianchi', 'st-sta', 2160),
        emp('e-sof', 'Sofia', 'Gallo', 'st-cen', 1800, { availability: { 6: [] } }),
        emp('e-pao', 'Paolo', 'Ferri', 'st-sta', 1440, { availability: { 3: R('15:00', '21:00') } }),
        emp('e-ele', 'Elena', 'Marino', 'st-sta', 1440)
      ],
      authorizations: [], plans: {}, audit: []
    };
    // Limite contrattuale attivo su una persona, per mostrare il comportamento rigido.
    a.employees[1].limits.maxDays = { enabled: true, value: 6 };

    const bSettings = defaultSettings();
    bSettings.opening = { 0: R('08:00', '20:00'), 1: R('08:00', '20:00'), 2: R('08:00', '20:00'), 3: R('08:00', '20:00'), 4: R('08:00', '20:00'), 5: R('08:00', '20:00'), 6: [] };
    const b = {
      id: 'az-b', name: 'Ottica Levante', legalName: 'Ottica Levante S.n.c.', code: 'OLV', timezone: 'Europe/Rome', status: 'attiva',
      settings: bSettings,
      templates: [
        { id: 'b-mat', name: 'Apertura', start: m('08:00'), end: m('14:00'), type: 'standard', enabled: true },
        { id: 'b-pom', name: 'Chiusura', start: m('14:00'), end: m('20:00'), type: 'standard', enabled: true },
        { id: 'b-cmp', name: 'Rinforzo', start: m('11:00'), end: m('17:00'), type: 'overlap', enabled: true }
      ],
      stores: [{ id: 'st-por', code: 'POR', name: 'Porto', address: 'Lungomare 40', active: true, opening: {}, exceptions: {}, overlapDays: { 5: true }, templateIds: null }],
      employees: [
        emp('e-chi', 'Chiara', 'Fontana', 'st-por', 2160),
        emp('e-dav', 'Davide', 'Greco', 'st-por', 1440),
        emp('e-mat', 'Matteo', 'Riva', 'st-por', 1440, { availability: { 0: [] } })
      ],
      authorizations: [], plans: {}, audit: []
    };
    return {
      user: { name: 'Sofia Gallo', memberships: { 'az-a': 'amministratore', 'az-b': 'pianificatore' }, links: { 'az-a': 'e-sof' } },
      companies: [a, b]
    };
  }
  return { build, defaultSettings, defaultTemplates };
});
