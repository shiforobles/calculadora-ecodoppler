/**
 * Prótesis valvulares — criterios ASE 2024 (aprobados por Lucas 29/11/2026).
 * Casos ficticios armados en los bordes de cada corte.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/prosthesis.js');
const ao = m => P.evaluate({ posicion: 'aortica', ...m });
const mi = m => P.evaluate({ posicion: 'mitral', ...m });

test('sin mediciones no hay evaluación', () => {
    assert.equal(ao({}), null);
    assert.equal(mi({}), null);
});

test('aórtica con gradientes no elevados: normofunción', () => {
    assert.equal(ao({ vmax: 2.4, gm: 11, dvi: 0.52 }).nivel, 'normal');
    assert.equal(ao({ vmax: 3.0, gm: 19 }).nivel, 'normal');
});

test('aórtica: DVI bajo sin gradiente elevado avisa bajo flujo sin cambiar la conclusión', () => {
    const r = ao({ vmax: 2.5, gm: 15, dvi: 0.22 });
    assert.equal(r.nivel, 'normal');
    assert.match(r.notas.join(' '), /bajo flujo/);
});

test('aórtica: gradiente elevado se define con Vmax > 3 o GM ≥ 20', () => {
    assert.notEqual(ao({ vmax: 3.1, dvi: 0.2, at: 140 }).nivel, 'normal');
    assert.notEqual(ao({ gm: 20, dvi: 0.2, at: 140 }).nivel, 'normal');
});

test('aórtica: DVI < 0,25 con pico tardío = estenosis (ejemplo de la diapositiva)', () => {
    const r = ao({ vmax: 4.9, gm: 58, dvi: 0.16, at: 140 });
    assert.equal(r.nivel, 'estenosis');
    assert.equal(r.pico, 'tardio');
    assert.equal(r.informe, 'Parámetros sugestivos de estenosis protésica significativa');
});

test('aórtica: DVI 0,25–0,29 = posible estenosis', () => {
    assert.equal(ao({ vmax: 3.5, gm: 25, dvi: 0.25, at: 90 }).nivel, 'posible');
    assert.equal(ao({ vmax: 3.5, gm: 25, dvi: 0.29, at: 90 }).nivel, 'posible');
});

test('aórtica: DVI ≥ 0,30 con pico precoz → alto flujo o mismatch según iEOA', () => {
    assert.equal(ao({ vmax: 3.4, gm: 22, dvi: 0.30, at: 80, ieoa: 0.95 }).nivel, 'alto_flujo');
    const mod = ao({ vmax: 3.4, gm: 22, dvi: 0.35, at: 80, ieoa: 0.80 });
    assert.equal(mod.nivel, 'ppm'); assert.match(mod.informe, /moderado$/);
    const sev = ao({ vmax: 3.4, gm: 22, dvi: 0.35, at: 80, ieoa: 0.60 });
    assert.match(sev.informe, /severo$/);
});

test('aórtica: DVI y pico discordantes = posible estenosis', () => {
    assert.equal(ao({ vmax: 3.5, gm: 25, dvi: 0.40, at: 120 }).nivel, 'posible');
    assert.equal(ao({ vmax: 3.5, gm: 25, dvi: 0.20, at: 80 }).nivel, 'posible');
});

test('aórtica: AT/ET manda sobre AT cuando se cargó el tiempo de eyección', () => {
    // AT 95 ms sería precoz, pero AT/ET 95/240 = 0,40 es tardío
    const r = ao({ vmax: 3.5, gm: 25, dvi: 0.20, at: 95, et: 240 });
    assert.equal(r.pico, 'tardio'); assert.equal(r.nivel, 'estenosis');
    assert.equal(ao({ vmax: 3.5, gm: 25, dvi: 0.40, at: 105, et: 320 }).pico, 'precoz');
});

test('aórtica: gradiente elevado sin DVI ni AT no se informa como normal', () => {
    const r = ao({ vmax: 4, gm: 40 });
    assert.equal(r.nivel, 'insuficiente');
    assert.doesNotMatch(r.informe, /Normofunci/);
});

test('mitral: cortes de la tabla en cada borde', () => {
    const c = P.CORTES_MITRAL;
    assert.deepEqual([1.8, 1.9, 2.4, 2.5].map(c.vmax.cat), [0, 1, 1, 2]);
    assert.deepEqual([5, 6, 10, 11].map(c.gm.cat), [0, 1, 1, 2]);
    assert.deepEqual([2.1, 2.2, 2.5, 2.6].map(c.dvi.cat), [0, 1, 1, 2]);
    assert.deepEqual([2.0, 1.9, 1.0, 0.9].map(c.eoa.cat), [0, 1, 1, 2]);
    assert.deepEqual([129, 130, 200, 201].map(c.pht.cat), [0, 1, 1, 2]);
});

test('mitral: integración de la tabla', () => {
    assert.equal(mi({ vmax: 1.6, gm: 4, dvi: 1.8, pht: 100 }).nivel, 'normal');
    assert.equal(mi({ vmax: 2.0, gm: 7, dvi: 2.3, pht: 150 }).nivel, 'posible');
    assert.equal(mi({ vmax: 2.7, gm: 14, dvi: 2.8, pht: 230 }).nivel, 'estenosis');
    assert.equal(mi({ pht: 250 }).nivel, 'posible');
});

test('mitral: gradiente elevado con DVI y PHT normales → alto flujo o mismatch', () => {
    assert.equal(mi({ vmax: 2.2, gm: 8, dvi: 1.8, pht: 100 }).nivel, 'alto_flujo');
    const r = mi({ vmax: 2.2, gm: 8, dvi: 1.8, ieoa: 0.85 });
    assert.equal(r.nivel, 'ppm'); assert.match(r.informe, /severo$/);
});

test('mitral: avisa que la EOA por continuidad no vale con insuficiencia', () => {
    const r = mi({ vmax: 1.7, gm: 4, eoa: 2.2, insuficiencia: 'paravalvular' });
    assert.match(r.notas.join(' '), /continuidad/);
});

test('tricúspide conserva el criterio previo (GM > 6)', () => {
    assert.equal(P.evaluate({ posicion: 'tricuspide', gm: 7 }).nivel, 'estenosis');
    assert.equal(P.evaluate({ posicion: 'tricuspide', gm: 5 }).nivel, 'normal');
});
