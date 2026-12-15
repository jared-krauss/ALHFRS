




























(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ALHFRSCounters = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';




  const CONFIG = {


    promotionThreshold: 6,



    countries: ['England', 'Wales', 'Scotland', 'Northern Ireland'],




    operatorCountry: {
      'Metropolitan Police': 'England',
      'South Wales Police': 'Wales',
      'British Transport Police': null,
      'Facewatch / Sainsbury\'s': null,

      'Police Scotland': 'Scotland',
      'Police Service of Northern Ireland': 'Northern Ireland',
    },


    londonBBox: { latMin: 51.28, latMax: 51.69, lonMin: -0.51, lonMax: 0.34 },

    metrics: [
      { key: 'outcome_faces_scanned', label: 'Faces scanned' },
      { key: 'outcome_alerts', label: 'Alerts' },
      { key: 'outcome_true_alerts', label: 'Confirmed matches' },
      { key: 'outcome_false_alerts', label: 'False positives' },
      { key: 'outcome_arrests', label: 'Arrests' },
    ],

    unassignedLabel: 'Unassigned',
    restLabel: (country) => 'Rest of ' + country,
  };




  function deriveCountry(rec, cfg) {
    cfg = cfg || CONFIG;



    if (rec && typeof rec.country === 'string' && rec.country.trim()) {
      return rec.country.trim();
    }


    const mapped = rec && cfg.operatorCountry[rec.operator];
    if (mapped) return mapped;



    const b = cfg.londonBBox;
    const lat = rec && typeof rec.lat === 'number' ? rec.lat : null;
    const lon = rec && typeof rec.lon === 'number' ? rec.lon : null;
    if (lat !== null && lon !== null &&
        lat >= b.latMin && lat <= b.latMax && lon >= b.lonMin && lon <= b.lonMax) {
      return 'England';
    }


    return cfg.unassignedLabel;
  }





  function isLFR(rec) {
    if (!rec) return false;


    if (rec.tech) return String(rec.tech).toUpperCase() === 'LFR';
    if (rec.footage_lat !== undefined || rec.footage_lon !== undefined) return false;
    if (rec.police_force !== undefined && rec.operator === undefined) return false;
    return true;
  }






  function aggregate(records, cfg) {
    cfg = cfg || CONFIG;
    const out = { deployments: 0, metrics: {} };
    for (const m of cfg.metrics) {
      out.metrics[m.key] = { label: m.label, total: 0, reported: 0, zero: 0, unknown: 0 };
    }
    for (const rec of records || []) {
      if (!isLFR(rec)) continue;
      out.deployments++;
      for (const m of cfg.metrics) {
        const slot = out.metrics[m.key];
        const v = rec[m.key];
        if (v === null || v === undefined || v === '') { slot.unknown++; continue; }
        const n = Number(v);
        if (!Number.isFinite(n)) { slot.unknown++; continue; }
        slot.reported++;
        if (n === 0) slot.zero++;
        slot.total += n;
      }
    }
    return out;
  }




  function groupByCountry(records, cfg) {
    cfg = cfg || CONFIG;
    const lfr = (records || []).filter(isLFR);

    const buckets = new Map();
    const ensure = (name) => {
      if (!buckets.has(name)) buckets.set(name, new Map());
      return buckets.get(name);
    };
    for (const c of cfg.countries) ensure(c);

    for (const rec of lfr) {
      const country = deriveCountry(rec, cfg);
      const byOp = ensure(country);
      const op = (rec && rec.operator) || 'Unknown operator';
      if (!byOp.has(op)) byOp.set(op, []);
      byOp.get(op).push(rec);
    }

    const countries = [];
    const order = cfg.countries.slice();
    for (const name of buckets.keys()) if (!order.includes(name)) order.push(name);

    for (const name of order) {
      const byOp = buckets.get(name);
      if (!byOp) continue;
      if (name === cfg.unassignedLabel && byOp.size === 0) continue;

      const promoted = [];
      const pooled = [];
      for (const [op, recs] of byOp.entries()) {
        (recs.length >= cfg.promotionThreshold ? promoted : pooled).push({ operator: op, records: recs });
      }
      promoted.sort((a, b) => b.records.length - a.records.length || a.operator.localeCompare(b.operator));

      const pooledRecords = pooled.reduce((acc, p) => acc.concat(p.records), []);
      const all = [].concat(...Array.from(byOp.values()));

      const lines = promoted.map((p) => ({
        label: p.operator,
        deployments: p.records.length,
        promoted: true,
        summary: aggregate(p.records, cfg),
      }));
      if (pooledRecords.length) {
        lines.push({
          label: cfg.restLabel(name),
          deployments: pooledRecords.length,
          promoted: false,
          operators: pooled.map((p) => p.operator).sort(),
          summary: aggregate(pooledRecords, cfg),
        });
      }

      countries.push({
        country: name,
        deployments: all.length,
        summary: aggregate(all, cfg),
        lines,
      });
    }
    return countries;
  }


  function summarise(records, cfg) {
    cfg = cfg || CONFIG;
    const lfr = (records || []).filter(isLFR);
    return {
      uk: aggregate(lfr, cfg),
      countries: groupByCountry(lfr, cfg),
      threshold: cfg.promotionThreshold,
    };
  }


  function formatNumber(n) {
    return Number(n || 0).toLocaleString('en-GB');
  }









  const NOT_AVAILABLE = 'N/A';

  function displayValue(slot) {
    if (!slot || slot.reported === 0) return NOT_AVAILABLE;
    return formatNumber(slot.total);
  }



  function coverageNote(slot, deployments) {
    if (!slot) return '';
    if (deployments > 0 && slot.reported === 0) {
      return 'No figure published by any of these ' + formatNumber(deployments) +
             ' deployments, so no total can be shown.';
    }
    if (slot.reported === deployments && deployments > 0) {
      return 'Reported by all ' + formatNumber(deployments) + ' deployments.';
    }
    const parts = [
      'Reported by ' + formatNumber(slot.reported) + ' of ' + formatNumber(deployments) + ' deployments',
    ];
    if (slot.zero > 0) {
      parts.push(formatNumber(slot.zero) + ' of those recorded zero — a real figure, not a gap');
    }
    if (slot.unknown > 0) {
      parts.push(formatNumber(slot.unknown) + ' published nothing, so the true total is higher');
    }
    return parts.join('. ') + '.';
  }

  return {
    CONFIG,
    deriveCountry,
    isLFR,
    aggregate,
    groupByCountry,
    summarise,
    formatNumber,
    displayValue,
    coverageNote,
  };
});
