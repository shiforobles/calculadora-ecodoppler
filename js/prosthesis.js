/**
 * Evaluación de prótesis valvulares — ASE 2024
 * (Zoghbi WA et al. Guidelines for the evaluation of prosthetic valve function
 *  with cardiovascular imaging. J Am Soc Echocardiogr 2024;37:2-63)
 *
 * Función pura, sin DOM: recibe las mediciones y devuelve la categoría, el texto
 * para la pantalla y la frase para el informe. La usa ui-controller.js.
 *
 * Aórtica (algoritmo con Vmax > 3 m/s o GM ≥ 20 mmHg):
 *   pico precoz = AT < 100 ms (o AT/ET < 0,37 si se cargó el tiempo de eyección)
 *   DVI ≥ 0,30 + pico precoz → prótesis normal → iEOA > 0,85 alto flujo / ≤ 0,85 mismatch
 *   DVI 0,25–0,29            → posible estenosis
 *   DVI < 0,25 + pico tardío → estenosis
 *   DVI y pico discordantes  → posible estenosis
 *
 * Mitral (tabla de tres columnas):
 *                     Normal   Posible estenosis   Sugiere estenosis significativa
 *   Vmax (m/s)        < 1,9    1,9–2,5             ≥ 2,5
 *   GM (mmHg)         ≤ 5      6–10                > 10
 *   VTI prót/VTI TSVI < 2,2    2,2–2,5             > 2,5
 *   EOA (cm²)         ≥ 2,0    1–2                 < 1
 *   PHT (ms)          < 130    130–200             > 200
 *   Integración: ≥ 2 en la columna significativa → estenosis significativa;
 *   1 significativo o ≥ 2 en posible/significativa → posible estenosis.
 *   Gradiente elevado con DVI < 2,2 y PHT normal → alto flujo / regurgitación / mismatch.
 */
(function (root) {
    const TEXTO = {
        normal: 'Parámetros hemodinámicos sugestivos de Normofunción',
        estenosis: 'Parámetros sugestivos de estenosis protésica significativa',
        posible: 'Parámetros de posible estenosis protésica',
        altoFlujoAo: 'Parámetros sugerentes de estado de Alto Flujo',
        altoFlujoMi: 'Parámetros sugerentes de estado de Alto Flujo o Regurgitación intracardiaca',
        insuficiente: 'Gradientes protésicos elevados, sin datos suficientes para diferenciar estenosis, alto flujo o mismatch',
        obstruccionTric: 'Parámetros sugestivos de Obstrucción Protésica Tricuspídea',
    };

    const num = v => {
        const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
        return Number.isFinite(n) && n > 0 ? n : 0;
    };

    function mismatch(ieoa, moderado, severo) {
        // Devuelve 'severo', 'moderado' o null
        if (!ieoa) return null;
        if (ieoa <= severo) return 'severo';
        if (ieoa <= moderado) return 'moderado';
        return null;
    }

    function evaluarAortica(m) {
        const { vmax, gm, dvi, ieoa, at, et } = m;
        const atEt = at && et ? at / et : 0;
        const notas = [];

        let pico = null; // 'precoz' | 'tardio' | null
        if (atEt) pico = atEt >= 0.37 ? 'tardio' : 'precoz';
        else if (at) pico = at >= 100 ? 'tardio' : 'precoz';

        const elevado = vmax > 3 || gm >= 20;
        const base = { atEt, pico };

        if (!elevado) {
            if (dvi && dvi < 0.25) notas.push('DVI < 0,25 con gradientes no elevados: descartar bajo flujo (función del VI, volumen sistólico).');
            return { ...base, nivel: 'normal', pantalla: 'PARÁMETROS NORMOFUNCIONANTES', informe: TEXTO.normal, notas };
        }

        const posible = motivo => ({
            ...base, nivel: 'posible', pantalla: 'POSIBLE ESTENOSIS PROTÉSICA', informe: TEXTO.posible,
            notas: [motivo, 'Considerar: TSVI pequeño, PW mal posicionado en el TSVI o velocidad del jet subestimada.'],
        });

        if (dvi && dvi < 0.25) {
            if (pico === 'precoz') return posible('DVI < 0,25 con pico precoz (hallazgos discordantes).');
            if (!pico) notas.push('Falta el tiempo de aceleración para confirmar el pico tardío.');
            notas.push('Considerar: estenosis valvular (incluye trombosis / pannus) o subvalvular.');
            return { ...base, nivel: 'estenosis', pantalla: 'ESTENOSIS PROTÉSICA', informe: TEXTO.estenosis, notas };
        }
        if (dvi && dvi < 0.30) return posible('DVI 0,25–0,29.');
        if (dvi) {
            if (pico === 'tardio') return posible('DVI ≥ 0,30 con pico tardío (hallazgos discordantes).');
            if (!pico) notas.push('Falta el tiempo de aceleración para confirmar el pico precoz.');
            const ppm = mismatch(ieoa, 0.85, 0.65);
            if (ppm) {
                return { ...base, nivel: 'ppm', pantalla: `MISMATCH (PPM) ${ppm.toUpperCase()}`,
                    informe: `Parámetros compatibles con Mismatch Paciente-Prótesis (PPM) ${ppm}`, notas };
            }
            if (!ieoa) notas.push('Cargá el diámetro del TSVI para calcular la iEOA y diferenciar alto flujo de mismatch.');
            notas.push('Descartar anemia, sepsis, fiebre o insuficiencia aórtica significativa.');
            return { ...base, nivel: 'alto_flujo', pantalla: 'POSIBLE ALTO FLUJO (prótesis normal)', informe: TEXTO.altoFlujoAo, notas };
        }
        // Sin DVI
        if (pico === 'tardio') return posible('Pico tardío; falta el DVI para completar el algoritmo.');
        return {
            ...base, nivel: 'insuficiente', pantalla: 'GRADIENTES ELEVADOS — FALTA DVI', informe: TEXTO.insuficiente,
            notas: ['Cargá VTI TSVI y VTI de la prótesis (DVI) y el tiempo de aceleración.'],
        };
    }

    // 0 = normal, 1 = posible, 2 = significativa
    const CORTES_MITRAL = {
        vmax: { etiqueta: 'Vmax', cat: v => v >= 2.5 ? 2 : v >= 1.9 ? 1 : 0 },
        gm:   { etiqueta: 'GM',   cat: v => v > 10 ? 2 : v > 5 ? 1 : 0 },
        dvi:  { etiqueta: 'VTI prót/VTI TSVI', cat: v => v > 2.5 ? 2 : v >= 2.2 ? 1 : 0 },
        eoa:  { etiqueta: 'EOA',  cat: v => v < 1 ? 2 : v < 2 ? 1 : 0 },
        pht:  { etiqueta: 'PHT',  cat: v => v > 200 ? 2 : v >= 130 ? 1 : 0 },
    };

    function evaluarMitral(m) {
        const categorias = {};
        for (const [k, c] of Object.entries(CORTES_MITRAL)) if (m[k]) categorias[k] = c.cat(m[k]);
        const valores = Object.values(categorias);
        const nSig = valores.filter(c => c === 2).length;
        const nAlt = valores.filter(c => c >= 1).length;
        const base = { categorias };
        const notas = [];
        if (m.eoa && m.insuficiencia && m.insuficiencia !== 'no') {
            notas.push('La EOA por continuidad no es válida con insuficiencia mitral o aórtica significativa.');
        }

        const elevado = m.vmax >= 1.9 || m.gm > 5;
        if (elevado && m.dvi && m.dvi < 2.2 && (!m.pht || m.pht < 130)) {
            const ppm = mismatch(m.ieoa, 1.2, 0.9);
            if (ppm) {
                return { ...base, nivel: 'ppm', pantalla: `MISMATCH (PPM) ${ppm.toUpperCase()}`,
                    informe: `Parámetros compatibles con Mismatch Paciente-Prótesis (PPM) ${ppm}`, notas };
            }
            notas.push('Gradiente elevado con DVI y PHT normales: descartar alto flujo o insuficiencia mitral (peri)protésica.');
            return { ...base, nivel: 'alto_flujo', pantalla: 'POSIBLE ALTO FLUJO O REGURGITACIÓN', informe: TEXTO.altoFlujoMi, notas };
        }

        if (nSig >= 2) {
            notas.push('Considerar trombosis, pannus o degeneración de la prótesis.');
            return { ...base, nivel: 'estenosis', pantalla: 'SUGIERE ESTENOSIS SIGNIFICATIVA', informe: TEXTO.estenosis, notas };
        }
        if (nSig === 1 || nAlt >= 2) {
            return { ...base, nivel: 'posible', pantalla: 'POSIBLE ESTENOSIS PROTÉSICA', informe: TEXTO.posible, notas };
        }
        if (nAlt === 1) notas.push('Un solo parámetro en zona intermedia: integrar con los demás.');
        return { ...base, nivel: 'normal', pantalla: 'PARÁMETROS NORMOFUNCIONANTES', informe: TEXTO.normal, notas };
    }

    function evaluarTricuspide(m) {
        if (m.gm > 6) {
            return { nivel: 'estenosis', pantalla: 'ELEVACIÓN DE GRADIENTES - POSIBLE OBSTRUCCIÓN', informe: TEXTO.obstruccionTric, notas: [] };
        }
        return { nivel: 'normal', pantalla: 'PARÁMETROS NORMOFUNCIONANTES', informe: TEXTO.normal, notas: [] };
    }

    const ProsthesisEvaluator = {
        CORTES_MITRAL,
        TEXTO,
        /**
         * @param {object} p posicion ('aortica'|'mitral'|'tricuspide'), vmax, gm, dvi, eoa, ieoa, at, et, pht, insuficiencia
         * @returns {object|null} null si no hay ninguna medición para evaluar
         */
        evaluate(p) {
            const m = {
                vmax: num(p.vmax), gm: num(p.gm), dvi: num(p.dvi), eoa: num(p.eoa), ieoa: num(p.ieoa),
                at: num(p.at), et: num(p.et), pht: num(p.pht), insuficiencia: p.insuficiencia || 'no',
            };
            if (!(m.vmax || m.gm || m.dvi || m.eoa || (p.posicion === 'mitral' && m.pht))) return null;
            if (p.posicion === 'aortica') return evaluarAortica(m);
            if (p.posicion === 'mitral') return evaluarMitral(m);
            return evaluarTricuspide(m);
        },
    };

    if (typeof module !== 'undefined' && module.exports) module.exports = ProsthesisEvaluator;
    else root.ProsthesisEvaluator = ProsthesisEvaluator;
})(typeof window !== 'undefined' ? window : globalThis);
