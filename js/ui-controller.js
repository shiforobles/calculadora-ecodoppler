/**
 * UI Controller Module
 * Handles all DOM manipulation and user interactions
 */

class UIController {

    constructor(calculator, validator, miniCalc, qualityControl, motilityController) {
        this.calc = calculator;
        this.validator = validator;
        this.miniCalc = miniCalc || null;
        this.qc = qualityControl || null;
        this.motility = motilityController || null;
        this.state = {
            bsa: null,
            bmi: null,
            lvMass: null,
            lvMassIndex: null,
            rwt: null,
            geometry: null,
            cardiacOutput: null,
            protAlert: null,
            psap: null,
            diastolicResult: null
        };
        this.reportMode = 'narrativo';
        // Se marca cuando el usuario edita el informe a mano: lo editado es lo que se
        // guarda y no debe sobrescribirse por una regeneración sin avisar.
        this.reportEdited = false;
        this._reportSnapshot = null;
        this._lastStudySnapshot = null;
        this._studyRevision = 0;
        this._reportTextRevision = 0;
        this._aiRequestId = 0;
        this._indexedMeasurements = new Map();
    }

    /**
     * Initialize all event listeners
     */
    init() {
        // Expose Quick Fill function globally
        window.setTricuspidValues = (grade) => this.setTricuspidValues(grade);

        // Auto-calculate on input changes
        this.attachCalculationListeners();

        // Report mode toggle buttons
        const btnModeLista = document.getElementById('mode_lista');
        const btnModeNarrativo = document.getElementById('mode_narrativo');
        const btnModeIA = document.getElementById('mode_ia');
        if (btnModeLista) btnModeLista.addEventListener('click', () => this.setReportMode('lista'));
        if (btnModeNarrativo) btnModeNarrativo.addEventListener('click', () => this.setReportMode('narrativo'));
        if (btnModeIA) btnModeIA.addEventListener('click', () => this.generateAIReport());

        // El aviso de discrepancia del TSVI se refresca al editar el diámetro medido
        document.querySelectorAll('.tsvi-esperado').forEach(cont => {
            document.getElementById(cont.dataset.tsviRef)
                ?.addEventListener('input', () => this.updateExpectedLVOT());
        });

        // Presets: desplegable + administración
        this.renderPresetSelector();
        const selPreset = document.getElementById('preset_selector');
        document.getElementById('btn_aplicar_preset')?.addEventListener('click', () => {
            const nombre = selPreset?.value;
            if (!nombre) { this.showToast('Elegí un preset de la lista'); return; }
            this.applyPreset(nombre);
        });
        document.getElementById('btn_admin_presets')?.addEventListener('click', () => this.showPresetManager());

        this.refreshConfiguredAccess();
        this._initReportTracking();

        // Button event listeners
        const btnGenerate = document.getElementById('btn_generate');
        if (btnGenerate) btnGenerate.addEventListener('click', () => this.generateReport());

        const btnCopy = document.getElementById('btn_copy');
        if (btnCopy) btnCopy.addEventListener('click', () => this.copyReport());

        const btnSave = document.getElementById('btn_save_study');
        if (btnSave) btnSave.addEventListener('click', () => this.saveStudy());

        const btnViewSheet = document.getElementById('btn_view_sheet');
        if (btnViewSheet) btnViewSheet.addEventListener('click', () => {
            const url = window.GoogleSync ? GoogleSync.getSheetUrl() : '';
            if (GoogleSync.safeWebUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
            else this.showToast('⚙️ Configurá la URL del Sheet en ⚙️ primero');
        });

        const btnSyncSetup = document.getElementById('btn_sync_setup');
        if (btnSyncSetup) btnSyncSetup.addEventListener('click', () => this.showSyncSetupModal());

        const btnReset = document.getElementById('btn_reset');
        if (btnReset) {
            btnReset.addEventListener('click', () => this.resetAll());
        }

        // Motility toggle
        const motGlobal = document.getElementById('motilidad_global');
        if (motGlobal) {
            motGlobal.addEventListener('change', () => {
                this.toggleMotilityBox();
            });
        }

        // Valve toggles (progressive disclosure) - v14.0
        const valveSelects = ['im_grado', 'em_grado', 'ia_grado', 'ea_grado', 'ad_estado', 'vd_estado'];
        valveSelects.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('change', () => this.toggleValveBoxes());
        });

        // Mini-calculator toggles - v14.0
        const toggleCont = document.getElementById('toggle_continuidad');
        const togglePisa = document.getElementById('toggle_pisa');
        if (toggleCont) toggleCont.addEventListener('click', () => this.toggleMiniCalc('calc_continuidad'));
        if (togglePisa) togglePisa.addEventListener('click', () => this.toggleMiniCalc('calc_pisa'));

        // Mini-calculator actions - v14.0
        const btnCalcCont = document.getElementById('btn_calc_continuidad');
        const btnInjectAva = document.getElementById('btn_inject_ava');
        const btnCalcPisa = document.getElementById('btn_calc_pisa');
        const btnInjectPisa = document.getElementById('btn_inject_pisa');
        if (btnCalcCont) btnCalcCont.addEventListener('click', () => this.calcContinuity());
        if (btnInjectAva) btnInjectAva.addEventListener('click', () => this.injectAVA());
        if (btnCalcPisa) btnCalcPisa.addEventListener('click', () => this.calcPISA());
        if (btnInjectPisa) btnInjectPisa.addEventListener('click', () => this.injectPISA());

        // Lanús mode - v14.1
        const aiCalcMode = document.getElementById('ai_calc_mode');
        const btnCalcLanus = document.getElementById('btn_calc_lanus');
        const btnInjectLanus = document.getElementById('btn_inject_lanus');
        if (aiCalcMode) aiCalcMode.addEventListener('change', () => this.toggleLanusMode());
        if (btnCalcLanus) btnCalcLanus.addEventListener('click', () => this.calcLanus());
        if (btnInjectLanus) btnInjectLanus.addEventListener('click', () => this.injectLanus());

        // Voice Recognition - v14.2
        if (window.VoiceRecognition) {
            this.voiceRecognition = new VoiceRecognition(this);
            this.attachVoiceControls();
        }

        // Theme System
        this.initTheme();

        // Motility System - v14.3
        if (this.motility) {
            const patternSelector = document.getElementById('pattern-selector');
            const btnResetMotility = document.getElementById('btn-reset-motility');

            if (patternSelector) {
                patternSelector.addEventListener('change', (e) => {
                    this.motility.setPattern(e.target.value);
                });
            }

            if (btnResetMotility) {
                btnResetMotility.addEventListener('click', () => {
                    this.motility.reset();
                    if (patternSelector) patternSelector.value = 'none';
                });
            }
        }

        // Antecedentes Reactivity (v14.4)
        const antFa = document.getElementById('ant_fa');
        const antMcp = document.getElementById('ant_marcapasos');

        if (antFa) {
            antFa.addEventListener('change', () => {
                if (antFa.checked) {
                    const ritmoSel = document.getElementById('ritmo');
                    if (ritmoSel) ritmoSel.value = 'fa';
                }
            });
        }

        if (antMcp) {
            antMcp.addEventListener('change', () => {
                if (antMcp.checked) {
                    const condSel = document.getElementById('conduccion');
                    if (condSel) condSel.value = 'marcapasos';
                }
            });
        }

        // ASIA Module (v14.5)
        const asiaCheck = document.getElementById('asia_check');
        const asiaExcursion = document.getElementById('asia_excursion');

        if (asiaCheck) {
            asiaCheck.addEventListener('change', () => {
                const fields = document.getElementById('asia_fields');
                if (fields) fields.style.display = asiaCheck.checked ? 'block' : 'none';
            });
        }

        if (asiaExcursion) {
            asiaExcursion.addEventListener('input', () => {
                this.validateASIA(asiaExcursion.value);
            });
        }

        // Pericardium Module (v14.6)
        const peCheck = document.getElementById('pe_presente');
        const peSize = document.getElementById('pe_tamano');

        if (peCheck) {
            peCheck.addEventListener('change', () => {
                const advancedBox = document.getElementById('pe_advanced_box');
                const normalFeedback = document.getElementById('pe_normal_feedback');
                if (advancedBox) advancedBox.style.display = peCheck.checked ? 'block' : 'none';
                if (normalFeedback) normalFeedback.style.display = peCheck.checked ? 'none' : 'block';
            });
        }

        if (peSize) {
            peSize.addEventListener('input', () => {
                this.validatePericardium(peSize.value);
            });
        }

        // Tricuspid Module (v14.8 Advanced)
        const itGrado = document.getElementById('it_grado');
        const btnTogglePisaIt = document.getElementById('btn_toggle_pisa_it');
        const btnCalcPisaIt = document.getElementById('btn_calc_pisa_it');

        if (itGrado) {
            itGrado.addEventListener('change', () => {
                const box    = document.getElementById('box_tricuspide');
                const nvDesc = document.getElementById('it_nv_desc');
                const val    = itGrado.value;
                if (box)    box.style.display    = (val === 'no_valorable') ? 'none' : 'block';
                if (nvDesc) nvDesc.style.display = (val === 'no_valorable') ? 'flex'  : 'none';
                // Anular vel_it cuando IT no es valorable (no se puede medir velocidad)
                if (val === 'no_valorable') {
                    const velItEl = document.getElementById('vel_it');
                    if (velItEl) { velItEl.value = ''; velItEl.dispatchEvent(new Event('input', { bubbles: true })); }
                }
                this.updateITGradeColor();
                if (window.tricuspidRegurgitation) window.tricuspidRegurgitation.updateState();
            });
        }

        // Trigger severity check on relevant inputs
        const qcInputs = ['it_vc', 'it_ore', 'it_vr', 'it_flujo_hep'];
        qcInputs.forEach(id => {
            const el = document.getElementById(id);
            if (el) {
                el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
                    this.validateTricuspidSeverity();
                });
            }
        });

        if (btnTogglePisaIt) {
            btnTogglePisaIt.addEventListener('click', () => {
                const container = document.getElementById('pisa_it_container');
                if (container) container.style.display = container.style.display === 'none' ? 'block' : 'none';
            });
        }

        if (btnCalcPisaIt) {
            btnCalcPisaIt.addEventListener('click', () => {
                this.calculatePISATricuspid();
            });
        }

        // Anatomical View Extension
        if (window.MotilityAnatomicalView) {
            this.anatomicalView = new MotilityAnatomicalView(this.motility);
            const toggleView = document.getElementById('toggle-anatomical-view');
            const bullseyeContainer = document.getElementById('bullseye-container');
            const anatomicalContainer = document.getElementById('anatomical-container');

            if (toggleView && bullseyeContainer && anatomicalContainer) {
                toggleView.addEventListener('change', (e) => {
                    if (e.target.checked) {
                        bullseyeContainer.style.display = 'none';
                        anatomicalContainer.style.display = 'block';
                    } else {
                        bullseyeContainer.style.display = 'block';
                        anatomicalContainer.style.display = 'none';
                    }
                });
            }
        }

        // Show/Hide Regional Motility Section - v14.4
        const motGlobalSelect = document.getElementById('motilidad_global');
        const motRegionalSection = document.getElementById('motility-regional-section');
        if (motGlobalSelect && motRegionalSection) {
            motGlobalSelect.addEventListener('change', (e) => {
                if (e.target.value === 'alterada') {
                    motRegionalSection.style.display = 'block';
                } else {
                    motRegionalSection.style.display = 'none';
                    if (this.motility) {
                        this.motility.reset();
                        const ps = document.getElementById('pattern-selector');
                        if (ps) ps.value = 'none';
                    }
                }
            });
        }

        // Prosthesis Module UI Toggles (v14.9)
        const protCheck = document.getElementById('prot_check');
        const protPosicion = document.getElementById('prot_posicion');

        if (protCheck) {
            protCheck.addEventListener('change', () => {
                const container = document.getElementById('protesis_container');
                if (container) container.style.display = protCheck.checked ? 'block' : 'none';
                this.calculateAll();
            });
        }

        if (protPosicion) {
            protPosicion.addEventListener('change', () => {
                const atContainer = document.getElementById('prot_at_container');
                const phtContainer = document.getElementById('prot_pht_container');
                const etContainer = document.getElementById('prot_et_container');
                const aortica = protPosicion.value === 'aortica';
                const mitral = protPosicion.value === 'mitral';
                if (atContainer) atContainer.style.display = aortica ? 'block' : 'none';
                if (etContainer) etContainer.style.display = aortica ? 'block' : 'none';
                if (phtContainer) phtContainer.style.display = mitral ? 'block' : 'none';
                this.calculateAll();
            });
        }

        // Initial calculation and valve box visibility
        this.calculateAll();
        if (this.toggleValveBoxes) this.toggleValveBoxes();
        this.updateITGradeColor();
    }

    /**
     * Attach listeners to all calculation-triggering inputs
     */
    attachCalculationListeners() {
        const calcFields = [
            'peso', 'altura', 'sexo',
            'siv', 'pp', 'ddvi', 'fevi',
            'onda_e', 'onda_a', 'onda_e_prime_septal', 'onda_e_prime_lateral',
            'ctx_bcri', 'ctx_mac', 'ctx_im', 'ctx_mcp', 'ctx_valsalva', 'diast_exclusion', 'em_grado',
            'vol_ai', 'vel_it', 'pad', 'paat', 'triv', 'td',
            'lvot_diam', 'lvot_vti', 'fc',
            'motilidad_global',
            'ao_raiz', 'ao_asc', 'ad_area'
        ];

        calcFields.forEach(fieldId => {
            const element = document.getElementById(fieldId);
            if (element) {
                const eventType = element.tagName === 'SELECT' ? 'change' : 'input';
                element.addEventListener(eventType, () => {
                    this.calculateAll();
                });
            }
        });

        // Prosthesis Calc Fields
        const protCalcFields = [
            'prot_vmax', 'prot_gm', 'prot_vti_pr', 'prot_at', 'prot_et', 'prot_pht',
            'prot_diam_tsvi', 'prot_vti_tsvi', 'prot_insuficiencia', 'prot_tipo'
        ];
        protCalcFields.forEach(fieldId => {
            const el = document.getElementById(fieldId);
            if (el) {
                el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
                    this.calculateAll();
                });
            }
        });

        // Use change for select
        const padSelect = document.getElementById('pad');
        if (padSelect) {
            padSelect.addEventListener('change', () => this.calculateAll());
        }

        // PAAT Badge
        const paatInput = document.getElementById('paat');
        if (paatInput) {
            paatInput.addEventListener('input', () => {
                this.updatePAATBadge();
                this.calculateAll();
            });
        }

        // Sync TR Velocity inputs (Right Cavities <-> Tricuspid Advanced)
        const velIt = document.getElementById('vel_it');
        const itVelMax = document.getElementById('it_vel_max');

        if (velIt && itVelMax) {
            velIt.addEventListener('input', () => {
                itVelMax.value = velIt.value;
            });
            itVelMax.addEventListener('input', () => {
                velIt.value = itVelMax.value;
                this.calculateAll(); // Trigger calc from new input
            });
        }
    }

    /**
     * Main calculation orchestrator (debounced to avoid recalculating on every keystroke)
     */
    calculateAll() {
        clearTimeout(this._calcDebounceTimer);
        this._calcDebounceTimer = setTimeout(() => this.calculateNow(), 150);
    }

    /** Termina los cálculos antes de consumirlos; escribir conserva el debounce. */
    calculateNow() {
        clearTimeout(this._calcDebounceTimer);
        this._calcDebounceTimer = null;
        const previousBSA = this.state.bsa;
        this.calculateBSA();
        this._refreshIndexedMeasurements();
        if (previousBSA !== this.state.bsa) {
            ['cont_result', 'lanus_result'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = '';
            });
        }
        this.calculateLVMassAndGeometry();
        this.calculateDiastolicFunction();
        this.calculatePSAP();
        this.calculateCardiacOutput();
        this.calculateRightChambers();
        this.evaluarProtesis();
        if (this.updatePAATBadge) this.updatePAATBadge();
        if (this.updateAorticDisplay) this.updateAorticDisplay();
        this.updateExpectedLVOT();
        this.validateInputs();
        this._trackStudyChanges();
    }

    /**
     * Evaluate Prosthetic Valve Hemodynamics (v14.9)
     */
    evaluarProtesis() {
        const check = document.getElementById('prot_check');
        // Una evaluación sin mediciones no puede reutilizar la interpretación anterior.
        this.state.protAlert = null;
        ['prot_dvi_disp', 'prot_eoa_disp', 'prot_ieoa_disp', 'prot_atet_disp'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = '-';
        });
        ['prot_metrics', 'prot_feedback', 'prot_detail'].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.style.display = 'none'; if (id !== 'prot_metrics') el.textContent = ''; }
        });
        if (!check || !check.checked) return;

        const posEl = document.getElementById('prot_posicion');
        if (!posEl) return;
        const pos = posEl.value;
        const val = id => parseFloat(String(document.getElementById(id)?.value ?? '').replace(',', '.')) || 0;
        const vmax = val('prot_vmax');
        const gm = val('prot_gm');
        const vtiPr = val('prot_vti_pr');
        const diamTsvi = val('prot_diam_tsvi');
        const vtiTsvi = val('prot_vti_tsvi');
        const at = pos === 'aortica' ? val('prot_at') : 0;
        const et = pos === 'aortica' ? val('prot_et') : 0;
        const pht = pos === 'mitral' ? val('prot_pht') : 0;
        const bsa = this.state.bsa || 0;

        let dvi = 0;
        let eoa = 0;
        let ieoa = 0;

        // DVI: aórtica = VTI TSVI / VTI prótesis · mitral = VTI prótesis / VTI TSVI
        if (vtiPr > 0 && vtiTsvi > 0) {
            if (pos === 'aortica') dvi = vtiTsvi / vtiPr;
            else if (pos === 'mitral') dvi = vtiPr / vtiTsvi;
        }

        // EOA por continuidad
        if (diamTsvi > 0 && vtiTsvi > 0 && vtiPr > 0) {
            const areaTsvi = 0.785 * Math.pow(diamTsvi / 10, 2); // diam in mm -> area in cm²
            eoa = (areaTsvi * vtiTsvi) / vtiPr;
            if (bsa > 0) ieoa = eoa / bsa;
        }

        const dviDisp = document.getElementById('prot_dvi_disp');
        const eoaDisp = document.getElementById('prot_eoa_disp');
        const ieoaDisp = document.getElementById('prot_ieoa_disp');
        const atetDisp = document.getElementById('prot_atet_disp');
        const atetWrap = document.getElementById('prot_atet_wrap');
        if (dviDisp) dviDisp.textContent = dvi > 0 ? dvi.toFixed(2) : '-';
        if (eoaDisp) eoaDisp.textContent = eoa > 0 ? eoa.toFixed(2) : '-';
        if (ieoaDisp) ieoaDisp.textContent = ieoa > 0 ? ieoa.toFixed(2) : '-';
        if (atetDisp) atetDisp.textContent = at > 0 && et > 0 ? (at / et).toFixed(2) : '-';
        if (atetWrap) atetWrap.style.display = pos === 'aortica' ? '' : 'none';

        const metricsDiv = document.getElementById('prot_metrics');
        const feedbackDiv = document.getElementById('prot_feedback');
        const detailDiv = document.getElementById('prot_detail');
        if (!metricsDiv || !feedbackDiv) return;

        const Evaluator = (typeof ProsthesisEvaluator !== 'undefined') ? ProsthesisEvaluator
            : (typeof require === 'function' ? require('./prosthesis.js') : null);
        const r = Evaluator ? Evaluator.evaluate({
            posicion: pos, vmax, gm, dvi, eoa, ieoa, at, et, pht,
            insuficiencia: document.getElementById('prot_insuficiencia')?.value || 'no',
        }) : null;
        if (!r) return;

        metricsDiv.style.display = 'block';
        feedbackDiv.style.display = 'block';
        this.state.protAlert = r.informe;

        const tono = r.nivel === 'normal' ? 'ok' : r.nivel === 'estenosis' ? 'danger' : 'warn';
        feedbackDiv.className = `prot-feedback prot-feedback--${tono}`;
        feedbackDiv.textContent = r.pantalla;

        if (detailDiv) {
            const lineas = [];
            if (r.categorias) {
                const nombres = ['normal', 'posible estenosis', 'sugiere estenosis significativa'];
                const partes = Object.entries(r.categorias)
                    .map(([k, c]) => `${Evaluator.CORTES_MITRAL[k].etiqueta}: ${nombres[c]}`);
                if (partes.length) lineas.push(partes.join(' · '));
            }
            if (r.pico) lineas.push(`Pico ${r.pico === 'precoz' ? 'precoz' : 'tardío'}${r.atEt ? ` (AT/ET ${r.atEt.toFixed(2)})` : ` (AT ${at} ms)`}`);
            lineas.push(...(r.notas || []));
            detailDiv.textContent = lineas.join('\n');
            detailDiv.style.display = lineas.length ? 'block' : 'none';
        }
    }

    /**
     * Mediciones de prótesis que entran al informe solo si se cargaron:
     * EOA (mitral), tiempo de aceleración y AT/ET (aórtica), PHT (mitral).
     */
    _protesisMedicionesExtra() {
        const pos = document.getElementById('prot_posicion')?.value || '';
        const raw = id => String(document.getElementById(id)?.value ?? '').trim();
        const n = v => parseFloat(v.replace(',', '.')) || 0;
        const out = { eoa: '', at: '', atEt: '', pht: '' };
        if (pos === 'aortica') {
            const at = raw('prot_at'), et = raw('prot_et');
            if (n(at) > 0) out.at = at;
            if (n(at) > 0 && n(et) > 0) out.atEt = (n(at) / n(et)).toFixed(2);
        } else if (pos === 'mitral') {
            const eoa = document.getElementById('prot_eoa_disp')?.textContent?.trim();
            if (eoa && eoa !== '-') out.eoa = eoa;
            const pht = raw('prot_pht');
            if (n(pht) > 0) out.pht = pht;
        }
        return out;
    }

    /**
     * Calculate Right Chambers extensions (e.g. Indexed AD Area)
     */
    calculateRightChambers() {
        const adAreaEl = document.getElementById('ad_area');
        const adAreaIndexEl = document.getElementById('ad_area_index');
        if (!adAreaEl || !adAreaIndexEl) return;

        const adArea = parseFloat(adAreaEl.value);
        if (adArea > 0 && this.state.bsa > 0) {
            const indexed = adArea / this.state.bsa;
            adAreaIndexEl.value = indexed.toFixed(1);
        } else {
            adAreaIndexEl.value = '';
        }
    }

    /**
     * Calculate and display Body Surface Area
     */
    calculateBSA() {
        const weight = parseFloat(document.getElementById('peso').value);
        const height = parseFloat(document.getElementById('altura').value);

        if (weight && height) {
            this.state.bsa = this.calc.calculateBodySurface(weight, height);
            document.getElementById('sc_display').value = this.state.bsa.toFixed(2);
            this.calculateBMI(weight, height / 100); // height in meters
            this.updateBSAAlerts();
        } else {
            this.state.bsa = null;
            this.state.bmi = null;
            document.getElementById('sc_display').value = '';
            document.getElementById('bmi_display').value = '';
            const alertCont = document.getElementById('bsa_alert_container');
            if (alertCont) alertCont.style.display = 'none';
        }
    }

    /**
     * Calculate BMI and Classify (v14.9.1)
     */
    calculateBMI(weightKg, heightM) {
        if (heightM <= 0) return;
        const bmi = weightKg / (heightM * heightM);
        this.state.bmi = bmi; // Store in state for cross-referencing

        let classification = '';
        if (bmi < 18.5) classification = 'Bajo peso';
        else if (bmi < 25) classification = 'Normal';
        else if (bmi < 30) classification = 'Sobrepeso';
        else classification = 'Obesidad';

        const display = document.getElementById('bmi_display');
        if (display) {
            display.value = `${bmi.toFixed(1)} (${classification})`;
        }
    }

    /**
     * Check and toggle clinical alerts for extreme BSA (v14.9.1)
     */
    updateBSAAlerts() {
        const cnt = document.getElementById('bsa_alert_container');
        const icon = document.getElementById('bsa_alert_icon');
        const text = document.getElementById('bsa_alert_text');

        if (!cnt || !icon || !text) return;

        const bsa = this.state.bsa;
        if (!bsa) {
            cnt.style.display = 'none';
            return;
        }

        if (bsa < 1.5) {
            cnt.style.display = 'flex';
            cnt.style.backgroundColor = '#fef3c7'; // yellow-100
            cnt.style.color = '#92400e'; // yellow-800
            cnt.style.border = '1px solid #fde68a';
            icon.textContent = '⚠️';
            text.textContent = 'SC baja: interpretar volúmenes indexados con precaución';
        } else if (bsa > 2.3) {
            cnt.style.display = 'flex';
            cnt.style.backgroundColor = '#ffedd5'; // orange-100
            cnt.style.color = '#c2410c'; // orange-700
            cnt.style.border = '1px solid #fed7aa';
            icon.textContent = '⚠️';
            text.textContent = 'SC elevada: considerar impacto en indexación de cavidades';
        } else {
            cnt.style.display = 'none';
        }
    }

    /**
     * Calculate LV mass, geometry, and display results
     */
    calculateLVMassAndGeometry() {
        const ddvi = parseFloat(document.getElementById('ddvi').value);
        const pp = parseFloat(document.getElementById('pp').value);
        const siv = parseFloat(document.getElementById('siv').value);
        const sex = document.getElementById('sexo').value;

        if (!ddvi || !pp || !siv || !this.state.bsa) {
            document.getElementById('masa_info').innerHTML =
                '<span class="calc-label">Masa VI:</span><span class="calc-value">-</span>';
            // Reset stale geometry state so conclusions don't show old data
            this.state.geometry     = null;
            this.state.lvMass       = null;
            this.state.lvMassIndex  = null;
            this.state.rwt          = null;
            this.state.hypertensivePhenotype = false;
            return;
        }

        // Calculate LV mass
        this.state.lvMass = this.calc.calculateLVMass(ddvi, pp, siv);
        this.state.lvMassIndex = this.state.lvMass / this.state.bsa;

        // Calculate RWT
        this.state.rwt = this.calc.calculateRWT(pp, siv, ddvi);

        // Classify geometry (ddvi included so a dilated LV is not mislabeled "normal")
        this.state.geometry = this.calc.classifyLVGeometry(this.state.lvMassIndex, this.state.rwt, sex, parseFloat(ddvi) || 0);

        // Check for Concentric Hypertensive Phenotype
        let phenotypeAlert = '';
        this.state.hypertensivePhenotype = false;
        if (this.state.bmi > 30 && this.state.geometry.includes('Hipertrofia Concéntrica')) {
            phenotypeAlert = ' <span style="color: #c2410c; font-weight: 600; font-size: 0.85em;">(Sugestivo Fenotipo Hipertensivo)</span>';
            this.state.hypertensivePhenotype = true;
        }

        // Check for dilation
        const isDilated = this.calc.isLVDilated(ddvi, sex);
        const dilationText = isDilated ? ' <span style="color: var(--color-error);">(Dilatado)</span>' : '';

        // Update display
        document.getElementById('masa_info').innerHTML =
            this._buildGeometryDisplay(sex, dilationText, phenotypeAlert);
    }

    /**
     * TSVI esperado según antropometría, junto a cada campo de diámetro del TSVI.
     *
     * Es una referencia orientativa para controlar la medición: no autocompleta el
     * campo, no entra en el cálculo del AVA y no va al informe. Si el valor medido
     * difiere más de 2 mm del esperado, se marca para revisar el plano y el punto de
     * medición — es una señal de control, no un error.
     */
    updateExpectedLVOT() {
        const contenedores = document.querySelectorAll('.tsvi-esperado');
        if (!contenedores.length) return;

        const altura = parseFloat(document.getElementById('altura')?.value);
        const peso   = parseFloat(document.getElementById('peso')?.value);
        const sexo   = document.getElementById('sexo')?.value;
        const ref    = this.calc.estimateExpectedLVOT?.(altura, peso, sexo);

        contenedores.forEach(cont => {
            // Sin datos antropométricos no se muestra nada, sin mensajes de error
            if (!ref) { cont.innerHTML = ''; return; }

            const medido = parseFloat(document.getElementById(cont.dataset.tsviRef)?.value);
            const difiere = medido && Math.abs(medido - ref.esperado) > 2;

            cont.innerHTML = `
                <div style="font-size:.75rem; opacity:.75; margin-top:.2rem;">
                    TSVI esperado: <strong>${ref.esperado.toFixed(1)} mm</strong>
                    <span style="opacity:.8;">(rango ${ref.min.toFixed(1)}–${ref.max.toFixed(1)})</span>
                </div>
                ${difiere ? `<div style="font-size:.75rem; color:var(--color-warning, #b45309); margin-top:.15rem;">
                    ⚠ Difiere &gt;2 mm del esperado — revisar plano, zoom y punto de medición
                </div>` : ''}`;
        });
    }

    /**
     * Display de geometría: los dos parámetros que determinan la clasificación, cada
     * uno marcado como normal o alterado, y el resultado al final.
     *
     * La clasificación sale de una matriz de 2x2 (GPR × masa indexada) y mostrar sólo
     * el resultado obliga a recalcular mentalmente de dónde salió. Con los dos valores
     * a la vista se lee de un vistazo cuál de los dos está alterado.
     *
     * Sólo presentación: no toca la lógica de clasificación ni el informe.
     */
    _buildGeometryDisplay(sex, dilationText, phenotypeAlert) {
        const LIMITE_GPR  = 0.42;
        const limiteMasa  = sex === 'M' ? 115 : 95;   // g/m², ASE/EACVI

        const gpr  = this.state.rwt;
        const masa = this.state.lvMassIndex;
        const gprAlterado  = gpr > LIMITE_GPR;
        const masaAlterada = masa > limiteMasa;

        const OK    = 'var(--color-success, #16a34a)';
        const ALERT = 'var(--color-error, #dc2626)';
        const chip = (etiqueta, valor, alterado, referencia) => `
            <span title="${referencia}" style="white-space:nowrap;">
                <span class="calc-label">${etiqueta}</span>
                <strong style="color:${alterado ? ALERT : OK};">${valor}</strong>
                <span style="color:${alterado ? ALERT : OK};">${alterado ? '⚠' : '✓'}</span>
            </span>`;

        return `
            <div style="display:flex; flex-wrap:wrap; align-items:center; gap:.5rem .75rem;">
                ${chip('GPR', gpr.toFixed(2), gprAlterado, `Grosor parietal relativo — normal ≤ ${LIMITE_GPR}`)}
                <span style="opacity:.4;">·</span>
                ${chip('Masa', `${masa.toFixed(0)} g/m²`, masaAlterada,
                       `Masa VI indexada — normal ≤ 115 g/m² (varón) / ≤ 95 g/m² (mujer)`)}
                <span style="opacity:.4;">→</span>
                <strong class="calc-value">${this.state.geometry}</strong>${dilationText}${phenotypeAlert}
                <span style="flex-basis:100%; font-size:.72rem; opacity:.6;">
                    GPR normal ≤ ${LIMITE_GPR} · Masa normal ≤ ${limiteMasa} g/m² (${sex === 'M' ? 'varón' : 'mujer'})
                </span>
            </div>`;
    }

    /**
     * Update field states based on active special conditions (BCRI, MAC, IM Severa)
     */
    updateSpecialConditionsUI() {
        const bcri     = document.getElementById('ctx_bcri')?.checked;
        const mac      = document.getElementById('ctx_mac')?.checked;
        const imSevera = document.getElementById('ctx_im')?.checked;
        const mcp      = document.getElementById('ctx_mcp')?.checked;

        // BCRI → e' septal excluido: deshabilitar campo
        const eSeptalEl = document.getElementById('onda_e_prime_septal');
        if (eSeptalEl) {
            if (bcri) {
                eSeptalEl.value = '';
                eSeptalEl.disabled = true;
                eSeptalEl.placeholder = 'Excluido (BCRI)';
                eSeptalEl.style.opacity = '0.4';
                eSeptalEl.style.background = '#f1f5f9';
            } else {
                eSeptalEl.disabled = false;
                eSeptalEl.placeholder = 'TDI Septal';
                eSeptalEl.style.opacity = '';
                eSeptalEl.style.background = '';
            }
        }

        // MAC / IM Severa → E/e' no confiable: marcar visualmente el campo E/e'
        const eeRow = document.getElementById('ee_ratio_display');
        const eeLabel = eeRow?.closest('.form-group')?.querySelector('label');
        if (eeRow) {
            if (mac) {
                eeRow.style.borderColor = '#f59e0b';
                eeRow.style.background = '#fffbeb';
                if (eeLabel) eeLabel.textContent = "E/e' ⚠️ (no válido — MAC)";
            } else if (imSevera) {
                eeRow.style.borderColor = '#f59e0b';
                eeRow.style.background = '#fffbeb';
                if (eeLabel) eeLabel.textContent = "E/e' ⚠️ (sobreestimado — IM)";
            } else {
                eeRow.style.borderColor = '';
                eeRow.style.background = '';
                if (eeLabel) eeLabel.textContent = "Relación E/e'";
            }
        }

        // MCP → hint en E/e' label (umbral modificado a 15)
        if (mcp && !mac && !imSevera && eeLabel) {
            eeLabel.textContent = "E/e' (umbral >15 en MCP)";
        }
    }

    /**
     * Calculate and display diastolic function
     */
    calculateDiastolicFunction() {
        // Apply UI state for special conditions first
        this.updateSpecialConditionsUI();

        const E = parseFloat(document.getElementById('onda_e').value);
        const A = parseFloat(document.getElementById('onda_a').value);

        // Calculate e' average from septal + lateral (or just septal if lateral not entered)
        const eSeptal  = parseFloat(document.getElementById('onda_e_prime_septal')?.value);
        const eLateral = parseFloat(document.getElementById('onda_e_prime_lateral')?.value);
        let ePrime;
        if (!isNaN(eSeptal) && !isNaN(eLateral)) {
            ePrime = (eSeptal + eLateral) / 2;
            document.getElementById('onda_e_prime').value = ePrime.toFixed(1);
        } else if (!isNaN(eSeptal)) {
            ePrime = eSeptal;
            document.getElementById('onda_e_prime').value = ePrime.toFixed(1);
        } else if (!isNaN(eLateral)) {
            // BCRI: only lateral available
            ePrime = eLateral;
            document.getElementById('onda_e_prime').value = ePrime.toFixed(1);
        } else {
            ePrime = NaN;
            document.getElementById('onda_e_prime').value = '';
        }

        const LAVolIndex = parseFloat(document.getElementById('vol_ai').value);
        const TRVel = parseFloat(document.getElementById('vel_it').value);
        const LVEF = parseFloat(document.getElementById('fevi').value);
        const wallMotion = document.getElementById('motilidad_global').value;
        const ritmo = document.getElementById('ritmo').value;
        const context = {
            bcri:      document.getElementById('ctx_bcri')?.checked || false,
            mac:       document.getElementById('ctx_mac')?.checked || false,
            imSevera:  document.getElementById('ctx_im')?.checked || false,
            mcp:       document.getElementById('ctx_mcp')?.checked || false,
            valsalva:  document.getElementById('ctx_valsalva')?.checked || false,
            // Prótesis mitral → el algoritmo diastólico general no aplica (ASE)
            protesisMitral: (document.getElementById('prot_check')?.checked || false) &&
                            (document.getElementById('prot_posicion')?.value === 'mitral'),
            // Estenosis mitral de cualquier grado → la ASE excluye el algoritmo
            estenosisMitral: (document.getElementById('em_grado')?.value || 'no') !== 'no',
            exclusion: document.getElementById('diast_exclusion')?.value || '',
        };

        // Update E/A ratio
        if (E && A) {
            document.getElementById('ea_ratio_display').value = (E / A).toFixed(2);
        } else {
            document.getElementById('ea_ratio_display').value = '';
        }

        // Update E/e' ratio — annotate if MAC or IM Severa
        const eeEl = document.getElementById('ee_ratio_display');
        if (E && !isNaN(ePrime) && ePrime > 0) {
            const eeRatio = (E / ePrime).toFixed(1);
            if (context.mac) {
                eeEl.value = `${eeRatio} (no válido — MAC)`;
            } else if (context.imSevera) {
                eeEl.value = `${eeRatio} (sobreestimado — IM)`;
            } else {
                eeEl.value = eeRatio;
            }
        } else {
            eeEl.value = '';
        }

        const TRIV = parseFloat(document.getElementById('triv')?.value);
        const TD   = parseFloat(document.getElementById('td')?.value);
        const LARS = parseFloat(document.getElementById('diast_lars')?.value);
        const PVSD = parseFloat(document.getElementById('diast_pvsd')?.value);
        const age  = parseFloat(document.getElementById('edad')?.value) || 0;
        const fc   = parseFloat(document.getElementById('fc')?.value) || 0;
        // PSAP con la PAD estimada por VCI (mismo cálculo que calculatePSAP):
        // la ASE usa PSAP ≥35 como alternativa a IT ≥2.8 m/s
        const rapDiast = parseFloat(document.getElementById('pad')?.value) || 5;
        const PSAP = (TRVel > 0) ? this.calc.calculatePSAP(TRVel, rapDiast) : NaN;

        // Classify diastolic function
        this.state.diastolicResult = this.calc.classifyDiastolicFunction({
            E, A, ePrime, eSeptal, eLateral, LAVolIndex, TRVel, PSAP, LVEF, wallMotion, ritmo, context, TRIV, TD, LARS, PVSD, age, fc
        });

        // Update semaphore display
        this.updateDiastolicBadge(this.state.diastolicResult);

        // Store result for report generation
        document.getElementById('diastole_text_hidden').value = this.state.diastolicResult.description;
    }

    /**
     * Update the diastolic function badge (semaphore)
     */
    updateDiastolicBadge(result) {
        const badge = document.getElementById('diastole_result');
        badge.textContent = result.description;

        // Remove all status classes
        badge.className = 'diastole-badge';

        // Add appropriate status class
        badge.classList.add(`status-${result.severity}`);
    }

    /**
     * Calculate and display Stroke Volume, Cardiac Output, Cardiac Index
     */
    calculateCardiacOutput() {
        const lvotDiam = parseFloat(document.getElementById('lvot_diam')?.value);
        const lvotVti  = parseFloat(document.getElementById('lvot_vti')?.value);
        const hr       = parseFloat(document.getElementById('fc')?.value);
        const bsa      = this.state.bsa;

        this.state.cardiacOutput = null;
        const svEl = document.getElementById('gc_sv_display');
        const coEl = document.getElementById('gc_co_display');
        const ciEl = document.getElementById('gc_ci_display');
        if (!svEl) return;

        if (!lvotDiam || !lvotVti || lvotDiam <= 0 || lvotVti <= 0) {
            svEl.value = ''; coEl.value = ''; ciEl.value = '';
            return;
        }

        const result = this.calc.calculateCardiacOutput(lvotDiam, lvotVti, hr, bsa);
        if (!result) { svEl.value = ''; coEl.value = ''; ciEl.value = ''; return; }

        svEl.value = `${result.sv} ml`;
        coEl.value = result.co ? `${result.co} L/min` : '— (falta FC)';
        ciEl.value = result.ci ? `${result.ci} L/min/m²` : '— (falta FC o SC)';

        // Store for report
        this.state.cardiacOutput = result;
    }

    /**
     * Calculate and display PSAP
     */
    calculatePSAP() {
        const trVel = parseFloat(document.getElementById('vel_it').value);
        const rap = parseFloat(document.getElementById('pad').value) || 5;

        if (!trVel || trVel <= 0) {
            document.getElementById('psap_info').innerHTML =
                '<span class="calc-label">PSAP Estimada:</span><span class="calc-value">-</span>';
            // Sin velocidad de IT no hay PSAP: si no se borra, el informe hereda la del
            // estudio anterior y afirma una presión que en este paciente no se midió.
            this.state.psap = null;
            return;
        }

        this.state.psap = this.calc.calculatePSAP(trVel, rap);
        const classification = this.calc.classifyPulmonaryPressure(this.state.psap);

        // Color code based on ASE/ERS 2015 severity thresholds
        let color = 'var(--color-primary-dark)';
        if (this.state.psap > 70) color = 'var(--color-error)';
        else if (this.state.psap > 50) color = 'var(--color-warning)';
        else if (this.state.psap > 35) color = 'var(--color-info)';

        document.getElementById('psap_info').innerHTML =
            `<span class="calc-label">PSAP Estimada:</span>
             <span class="calc-value" style="color: ${color};">${this.state.psap} mmHg</span>
             <span class="calc-label">| ${classification}</span>`;
    }

    /**
     * Update PAAT Badge
     */
    updatePAATBadge() {
        const paatInput = document.getElementById('paat');
        const badge = document.getElementById('paat_badge');
        if (!paatInput || !badge) return;

        const val = parseFloat(paatInput.value);
        if (val && val < 100) {
            badge.style.display = 'inline-block';
            badge.className = 'severity-badge badge-severe'; // Red/Yellow
            badge.textContent = 'Sugestivo HTP';
        } else {
            badge.style.display = 'none';
        }
    }

    /**
     * Calculate HTP Probability (ASE 2016)
     * Returns { probability: string, signs: number }
     */
    calculateHTPProbability() {
        // 1. TR Velocity (ASE/ERS 2015 cut-points)
        const trVel = parseFloat(document.getElementById('vel_it').value) || 0;

        // 2. Count indirect signs (ASE/ERS 2015 — Groups A, B, C)
        let signs = 0;

        // Group A — ventricular morphology
        if (document.getElementById('htp_septum').checked) signs++;  // septum paradójico / aplanamiento
        if (document.getElementById('vd_estado').value === 'dilatado') signs++;  // RV dilatado (RV/LV > 1)

        // Group B — pulmonary artery
        if (document.getElementById('htp_pulmonar').checked) signs++;  // tronco pulmonar dilatado > 25 mm
        const paatNum = parseFloat(document.getElementById('paat').value);
        if (paatNum && paatNum < 105) signs++;  // PAAT < 105 ms (aceleración pulmonar corta)

        // Group C — IVC / right atrium
        const adArea = parseFloat(document.getElementById('ad_area').value);
        if (adArea && adArea > 18) signs++;  // área AD > 18 cm²

        // 3. Probability logic
        let prob = 'Baja';

        if (trVel <= 2.8) {
            if (signs === 0) prob = 'Baja';
            else if (signs >= 2) prob = 'Intermedia';
            else prob = 'Baja';  // 1 solo signo no sube probabilidad con VTR normal
        } else if (trVel <= 3.4) {
            if (signs === 0) prob = 'Intermedia';
            else prob = 'Alta';
        } else {
            prob = 'Alta';  // VTR > 3.4 m/s → siempre Alta
        }

        return { probability: prob, signs };
    }

    /**
     * Validate all inputs
     */
    validateInputs() {
        const fieldsToValidate = [
            'edad', 'peso', 'altura',
            'siv', 'pp', 'ddvi', 'dsvi', 'fevi',
            'onda_e', 'onda_a', 'onda_e_prime_septal', 'onda_e_prime_lateral',
            'vol_ai', 'ao_raiz', 'ao_asc',
            'tapse', 'vel_it', 'pad'
        ];

        this.validator.validateAll(fieldsToValidate);
    }

    /**
     * Toggle motility segmentaria box
     */
    toggleMotilityBox() {
        const motilidad = document.getElementById('motilidad_global').value;
        const box = document.getElementById('box_motilidad');
        box.style.display = motilidad === 'segmentaria' ? 'block' : 'none';
    }

    /**
     * Generate clinical report - ORIGINAL FORMAT
     */
    async generateReport({ confirmEdits = true } = {}) {
        try {
            // No pisar ediciones manuales sin consentimiento explícito
            const prevReport = document.getElementById('resultado')?.value || '';
            if (confirmEdits && this.reportEdited && prevReport.trim()) {
                if (!confirm('El informe fue editado a mano. ¿Regenerarlo y descartar esos cambios?')) return false;
            }

            // No consumir un estado anterior al último input.
            this.calculateNow();

            // Run quality control if available - v14.0
            if (this.qc && this.runQualityControl) {
                if (!this.runQualityControl()) {
                    alert('⚠️ Hay errores críticos en los datos ingresados. Revise el Control de Calidad antes de generar el informe.');
                    return false;
                }
            }

            let report = '';

            // ========== COMPACT HEADER ==========
            report += `ECOCARDIOGRAMA DOPPLER CARDÍACO\n`;
            report += `${'='.repeat(80)}\n`;

            // Physical data
            const peso = document.getElementById('peso').value;
            const altura = document.getElementById('altura').value;
            const sc = document.getElementById('sc_display').value;
            const bmiDisp = document.getElementById('bmi_display').value;

            if (peso && altura) {
                if (bmiDisp) {
                    report += `Datos Físicos: Peso ${peso} kg | Altura ${altura} cm | SC ${sc} m² | IMC ${bmiDisp}.\n`;
                } else {
                    report += `Datos Físicos: Peso ${peso} kg | Altura ${altura} cm | SC ${sc} m².\n`;
                }
            }

            // Acoustic window warning
            if (document.getElementById('ventana').value === 'si') {
                report += `MALA VENTANA ACÚSTICA que limita la evaluación ecocardiográfica.\n`;
            }

            // Antecedentes + observaciones del médico
            const datosClinicosLista = this._buildDatosClinicos();
            if (datosClinicosLista) report += `${datosClinicosLista}\n`;

            // ========== 1. VENTRÍCULO IZQUIERDO ==========
            report += `1. VENTRÍCULO IZQUIERDO\n`;

            const siv = document.getElementById('siv').value;
            const pp = document.getElementById('pp').value;
            const ddvi = document.getElementById('ddvi').value;
            const dsvi = document.getElementById('dsvi').value;
            const fevi = document.getElementById('fevi').value;

            // Diameters and Mass
            let lvLine = `Diámetros: SIV ${siv} mm | PP ${pp} mm | DDVI ${ddvi} mm`;
            if (dsvi) lvLine += ` | DSVI ${dsvi} mm`;

            if (this.state.lvMassIndex > 0 && this.state.rwt > 0) {
                lvLine += ` - Masa VI Indexada: ${this.state.lvMassIndex.toFixed(0)} g/m². RWT: ${this.state.rwt.toFixed(2)}`;
                if (this.state.hypertensivePhenotype) {
                    lvLine += ` (Geometría e IMC > 30 sugieren Fenotipo Hipertensivo Concéntrico)`;
                }
            }
            report += `${lvLine}.\n`;

            // Systolic function. El WMSI queda acá, como dato objetivo junto a la FEy;
            // la descripción de la motilidad se informa una sola vez, en la conclusión.
            report += `Función Sistólica: FEy ${fevi}% (Simpson biplano)`;
            if (this.motility) {
                const wmsi = this.motility.calculateWMSI();
                if (wmsi && wmsi !== '—') report += `. WMSI ${wmsi}`;
            }
            report += `.\n`;

            // Diastolic function — Doppler measurements
            const ondaE = document.getElementById('onda_e').value;
            const ondaA = document.getElementById('onda_a').value;
            const ePrime = document.getElementById('onda_e_prime').value;

            if (ondaE || ePrime) {
                let diastolicText = `Evaluación Doppler Mitral y Tisular:`;
                if (ondaE) diastolicText += ` Onda E ${ondaE} cm/s`;
                if (ondaA) {
                    const eaRatio = document.getElementById('ea_ratio_display').value;
                    diastolicText += `, Onda A ${ondaA} cm/s (E/A ${eaRatio})`;
                }
                const tdVal = document.getElementById('td')?.value;
                if (tdVal) diastolicText += `, TD ${tdVal} ms`;

                if (ePrime) {
                    const eeRatio = document.getElementById('ee_ratio_display').value;
                    const eSeptal  = document.getElementById('onda_e_prime_septal')?.value;
                    const eLateral = document.getElementById('onda_e_prime_lateral')?.value;
                    let ePrimeText = (eSeptal && eLateral)
                        ? `e' septal ${eSeptal} / lateral ${eLateral} cm/s (promedio ${ePrime} cm/s)`
                        : (eSeptal ? `e' septal ${eSeptal} cm/s` : `e' lateral ${eLateral} cm/s`);
                    diastolicText += `, ${ePrimeText}`;
                    if (eeRatio) diastolicText += ` (E/e' ${eeRatio})`;
                }

                const trivVal = document.getElementById('triv')?.value;
                if (trivVal) diastolicText += `. TRIV ${trivVal} ms`;
                const larsVal = document.getElementById('diast_lars')?.value;
                if (larsVal) diastolicText += `. LARS (Strain AI) ${larsVal}%`;
                const pvsdVal = document.getElementById('diast_pvsd')?.value;
                if (pvsdVal) diastolicText += `. Venas Pulmonares S/D ${pvsdVal}`;
                if (document.getElementById('ctx_valsalva')?.checked) diastolicText += `. Valsalva (+)`;
                report += `${diastolicText}.\n`;
            }

            // Cardiac Output — abbreviated in VI description
            if (this.state.cardiacOutput) {
                const gc = this.state.cardiacOutput;
                const gcParts = [`VS ${gc.sv} ml`];
                if (gc.co) gcParts.push(`GC ${gc.co} L/min`);
                if (gc.ci) gcParts.push(`IC ${gc.ci} L/min/m²`);
                report += `Hemodinámica (TSVI): ${gcParts.join(' | ')}.\n`;
            }

            // ========== 2. AURÍCULA IZQUIERDA ==========
            report += `2. AURÍCULA IZQUIERDA\n`;
            const volAi = parseFloat(document.getElementById('vol_ai').value);

            // Volume only (severity classification goes to conclusions)
            report += `Volumen indexado: ${volAi} ml/m² (Referencia: <34 ml/m²).\n`;

            // ========== 3. VÁLVULA MITRAL ==========
            report += `3. VÁLVULA MITRAL\n`;
            const hasProtesis = document.getElementById('prot_check') && document.getElementById('prot_check').checked;
            const protPos = document.getElementById('prot_posicion') ? document.getElementById('prot_posicion').value : '';

            const getProtesisText = () => {
                const pPosEl = document.getElementById('prot_posicion');
                const pTipoEl = document.getElementById('prot_tipo');
                const pInsEl = document.getElementById('prot_insuficiencia');

                const pPosText = pPosEl.options[pPosEl.selectedIndex].text;
                const pTipoText = pTipoEl.options[pTipoEl.selectedIndex].text;
                const pNum = document.getElementById('prot_numero').value || 'Desconocido';
                const pVmax = document.getElementById('prot_vmax').value;
                const pGm = document.getElementById('prot_gm').value;
                const pDvi = document.getElementById('prot_dvi_disp').textContent;
                const pIeoa = document.getElementById('prot_ieoa_disp').textContent;
                const pIns = pInsEl.options[pInsEl.selectedIndex].text;

                let prt = `Reemplazo valvular ${pPosText.toLowerCase()} con prótesis ${pTipoText.toLowerCase()} (Modelo/Nº: ${pNum}).\n`;

                let pParams = [];
                if (pVmax) pParams.push(`Velocidad pico: ${pVmax} m/s`);
                if (pGm) pParams.push(`Gradiente medio: ${pGm} mmHg`);
                if (pParams.length > 0) prt += `${pParams.join('. ')}.\n`;

                let hParams = [];
                if (pDvi && pDvi !== '-') hParams.push(`Doppler Index (DVI): ${pDvi}`);
                if (pIeoa && pIeoa !== '-') hParams.push(`Área efectiva indexada (iEOA): ${pIeoa} cm²/m²`);
                const ext = this._protesisMedicionesExtra();
                if (ext.eoa) hParams.push(`Área efectiva (EOA): ${ext.eoa} cm²`);
                if (ext.at) hParams.push(`Tiempo de aceleración: ${ext.at} ms`);
                if (ext.atEt) hParams.push(`AT/ET: ${ext.atEt}`);
                if (ext.pht) hParams.push(`PHT: ${ext.pht} ms`);
                if (hParams.length > 0) prt += `${hParams.join('. ')}.\n`;

                if (pInsEl.value !== 'no') {
                    prt += `Se observa regurgitación ${pIns.toLowerCase()}.\n`;
                }
                return prt;
            };

            const morfMitral = document.getElementById('morf_mitral').value;
            const imGrado = document.getElementById('im_grado').value;
            const emGrado = document.getElementById('em_grado').value;

            if (hasProtesis && protPos === 'mitral') {
                report += getProtesisText();
            } else {
                report += `${morfMitral}.\n`;

                // Mitral Regurgitation - Parameters only
                // Mitral Regurgitation - Smart Module
                if (window.mitralRegurgitation && imGrado !== 'no' && imGrado !== 'minima') {
                    const imFindings = window.mitralRegurgitation.generateFindings();
                    if (imFindings) report += `${imFindings}${this._jetLineaLista('im')}\n`;
                } else if (imGrado !== 'no' && imGrado !== 'minima') {
                    // Fallback (should not happen if loaded correctly)
                    const imVc = document.getElementById('im_vc').value;
                    const imOre = document.getElementById('im_ore').value;
                    const imVr = document.getElementById('im_vr').value;

                    let params = [];
                    if (imVc) params.push(`VC ${imVc} mm`);
                    if (imOre) params.push(`ORE ${imOre} cm²`);
                    if (imVr) params.push(`VR ${imVr} ml`);
                    if (params.length > 0) {
                        report += `Parámetros de insuficiencia: ${params.join(', ')}.\n`;
                    }
                }

                // Mitral Stenosis - Smart Module
                if (window.mitralStenosis && emGrado !== 'no') {
                    const emFindings = window.mitralStenosis.generateFindings();
                    if (emFindings) report += `${emFindings}\n`;
                } else if (emGrado !== 'no') {
                    const emGradMedio = document.getElementById('em_grad_medio').value;
                    const emAreaPht = document.getElementById('em_area_pht').value;

                    let params = [];
                    if (emGradMedio) params.push(`Gradiente medio ${emGradMedio} mmHg`);
                    if (emAreaPht) params.push(`Área ${emAreaPht} cm²`);
                    if (params.length > 0) {
                        report += `Parámetros de estenosis: ${params.join(', ')}.\n`;
                    }
                }
            } // END MITRAL ELSE

            // ========== 4. VÁLVULA Y RAÍZ AÓRTICA ==========
            report += `4. VÁLVULA Y RAÍZ AÓRTICA\n`;

            const morfAortica = document.getElementById('morf_aortica').value;
            const eaGrado = document.getElementById('ea_grado').value;
            const iaGrado = document.getElementById('ia_grado').value;

            if (hasProtesis && protPos === 'aortica') {
                report += getProtesisText();
            } else {
                if (eaGrado === 'esclerosis') {
                    const eaVmax = document.getElementById('ea_vmax').value || '-';
                    if (morfAortica.includes('Esclerosis') || morfAortica.includes('Esclerocalcificación')) {
                        report += `${morfAortica} con Vmax ${eaVmax} m/s.\n`;
                    } else if (morfAortica.includes('Normal') || morfAortica.includes('Trivalva')) {
                        report += `Esclerosis valvular aórtica sin restricción de apertura con Vmax ${eaVmax} m/s.\n`;
                    } else {
                        report += `${morfAortica} con esclerosis valvular y Vmax ${eaVmax} m/s.\n`;
                    }
                } else {
                    report += `${morfAortica}.\n`;
                }

                // Aortic Stenosis - Parameters only
                if (eaGrado !== 'no' && eaGrado !== 'esclerosis') {
                    const eaVmax = document.getElementById('ea_vmax').value;
                    const eaGradMedio = document.getElementById('ea_grad_medio').value;
                    const eaAva = document.getElementById('ea_ava').value;
                    const eaAvaIndex = document.getElementById('ea_ava_index').value;
                    const eaCoef = document.getElementById('ea_coef').value;

                    let params = [];
                    if (eaVmax) params.push(`Vmax ${eaVmax} m/s`);
                    if (eaGradMedio) params.push(`Gradiente medio ${eaGradMedio} mmHg`);
                    if (eaAva) params.push(`Área ${eaAva} cm²`);
                    if (eaAvaIndex) params.push(`AVA indexada ${eaAvaIndex} cm²/m²`);
                    if (eaCoef) params.push(`Coef. adimensional ${eaCoef}`);
                    if (params.length > 0) {
                        report += `Parámetros de estenosis: ${params.join(', ')}.\n`;
                    }
                }

                // Aortic Regurgitation - Advanced Module v14.1
                if (window.aorticRegurgitationModule) {
                    // ONLY FINDINGS in description (Mapeo, params)
                    const iaoFindings = window.aorticRegurgitationModule.generateFindings();
                    if (iaoFindings) {
                        report += `${iaoFindings.trim()}${this._jetLineaLista('iao')}\n`;
                    } else if (iaGrado !== 'no' && iaGrado !== 'minima') {
                        // Fallback if manual grade is selected but no advanced data entered
                        report += `Insuficiencia Aórtica ${iaGrado}.\n`;
                    }
                } else if (iaGrado !== 'no' && iaGrado !== 'minima') {
                    report += `Insuficiencia Aórtica ${iaGrado}.\n`;
                }

            } // END AORTIC ELSE

            const aoRaiz = document.getElementById('ao_raiz').value;
            const aoAsc = document.getElementById('ao_asc').value;
            if (aoRaiz || aoAsc) {
                let aortaLine = '';
                if (aoRaiz) {
                    const aoRaizIndexed = sc ? (aoRaiz / sc / 10).toFixed(2) : null;
                    aortaLine += `Raíz aórtica: ${aoRaiz} mm`;
                    if (aoRaizIndexed) aortaLine += ` (${aoRaizIndexed} cm/m²)`;
                }
                if (aoAsc) {
                    const aoAscIndexed = sc ? (aoAsc / sc / 10).toFixed(2) : null;
                    if (aortaLine) aortaLine += ' | ';
                    aortaLine += `Aorta ascendente: ${aoAsc} mm`;
                    if (aoAscIndexed) aortaLine += ` (${aoAscIndexed} cm/m²)`;
                }
                report += `${aortaLine}.\n`;
            }

            // ========== 5. CAVIDADES DERECHAS ==========
            report += `5. CAVIDADES DERECHAS\n`;
            const tapse = parseFloat(document.getElementById('tapse').value);
            const adEstado = document.getElementById('ad_estado').value;
            const vdEstado = document.getElementById('vd_estado').value;
            const adArea = parseFloat(document.getElementById('ad_area').value);
            const adAreaIndex = parseFloat(document.getElementById('ad_area_index').value);
            const vdBasal = parseFloat(document.getElementById('vd_basal').value);
            const vdMedio = parseFloat(document.getElementById('vd_medio').value);
            const vdLongitud = parseFloat(document.getElementById('vd_longitud').value);

            // --- Aurícula Derecha (AD) Logica (Solo descripción) ---
            let adOutput = '';
            if (adArea > 0) {
                let indexText = '';
                if (!isNaN(adAreaIndex) && adAreaIndex > 0) {
                    indexText = ` (indexada ${adAreaIndex} cm²/m²)`;
                }
                adOutput = `Aurícula derecha: área ${adArea} cm²${indexText}. `;
            } else if (adEstado === 'dilatada') {
                adOutput = `Aurícula derecha dilatada. `;
            }

            // --- Ventrículo Derecho (VD) Logica (Solo descripción) ---
            let vdOutput = '';
            if (vdBasal > 0) {
                let dimensions = [`basal ${vdBasal} mm`];
                if (vdMedio > 0) dimensions.push(`medio ${vdMedio} mm`);
                if (vdLongitud > 0) dimensions.push(`longitud ${vdLongitud} mm`);
                vdOutput = `Ventrículo derecho: diámetros ${dimensions.join(', ')}. `;
            } else if (vdEstado === 'dilatado') {
                vdOutput = `Ventrículo derecho dilatado. `;
            }

            let rightCavitiesReportText = '';

            // Consolidate 'normal' output to avoid repetitive sentences
            if (!adOutput && !vdOutput) {
                rightCavitiesReportText = 'Cavidades derechas de dimensiones conservadas.\n';
            } else {
                if (!adOutput) adOutput = 'Aurícula derecha de dimensiones normales. ';
                if (!vdOutput) vdOutput = 'Ventrículo derecho de dimensiones normales. ';
                rightCavitiesReportText = adOutput + vdOutput + '\n';
            }

            report += rightCavitiesReportText;

            // VD Function with S' support
            const sPrima = parseFloat(document.getElementById('s_prima_vd').value);

            if (tapse >= 17 && (!sPrima || sPrima >= 10)) {
                report += `Función del VD conservada (TAPSE: ${tapse} mm`;
                if (sPrima) report += `, S' ${sPrima} cm/s`;
                report += `).`;
            } else {
                report += `Función del VD deprimida (TAPSE: ${tapse} mm`;
                if (sPrima) report += `, S' ${sPrima} cm/s`;
                report += `).`;
            }

            // Inject Pacemaker Catheter visualization here
            if (document.getElementById('ant_marcapasos').checked) {
                report += ` Se visualiza catéter de marcapasos en cavidades derechas.`;
            }
            report += `\n`;

            // Indirect HTP signs
            const htpSeptum = document.getElementById('htp_septum').checked;
            const htpPulmonar = document.getElementById('htp_pulmonar').checked;
            const paatEl = document.getElementById('paat');
            const htpAceleracion = paatEl && paatEl.value ? (parseFloat(paatEl.value) < 100) : false;

            /* Moved to Cavidades Derechas description
            if (htpSeptum || htpPulmonar || htpAceleracion) {
                 // ...
            }
            */

            // ========== 6. VÁLVULA TRICÚSPIDE ==========
            report += `6. VÁLVULA TRICÚSPIDE\n`;

            const itGrado = document.getElementById('it_grado').value;
            // it_mecanismo removed
            const velIt = document.getElementById('vel_it').value;

            if (itGrado === 'no_valorable') {
                report += `IT no valorable, no permite estimar PSAP`;
            } else {
                report += `Insuficiencia tricuspídea ${itGrado}`;

                // Advanced Metrics
                if (itGrado === 'moderada' || itGrado === 'severa' || itGrado === 'masiva' || itGrado === 'torrencial') {
                    const itVcVal = document.getElementById('it_vc').value;
                    if (itVcVal) report += `. Vena Contracta: ${itVcVal} mm`;

                    const itOre = document.getElementById('it_ore').value;
                    const itVr  = document.getElementById('it_vr').value;
                    if (itOre && itOre !== '' && itOre !== '-') {
                        report += `. PISA: ORE ${itOre} cm²`;
                        if (itVr && itVr !== '' && itVr !== '-') report += `, Vol. Regurgitante ${itVr} ml`;
                    }

                    if (document.getElementById('it_flujo_hep').value === 'reverso') {
                        report += `. Flujo en venas suprahepáticas con reverso sistólico`;
                    }
                }

                // Vmax y PSAP solo cuando hay grado medible
                if (velIt && parseFloat(velIt) >= 1.5) {
                    const rap = parseFloat(document.getElementById('pad').value) || 5;
                    const calcPsap = Math.round(4 * Math.pow(parseFloat(velIt), 2) + rap);
                    report += `. Vmax IT ${velIt} m/s`;
                    if (calcPsap > 0) report += `, PSAP estimada: ${calcPsap} mmHg`;
                }
            }

            report += `.`;
            if (itGrado !== 'no_valorable' && itGrado !== 'no') report += this._jetLineaLista('it');
            report += `\n`;

            // ========== 7. VÁLVULA PULMONAR ==========
            report += `7. VÁLVULA PULMONAR\n`;
            report += `Morfología y apertura conservada.\n`;


            // ========== 8. PERICARDIO ==========
            const peCheck = document.getElementById('pe_presente');
            const pePresente = peCheck ? peCheck.checked : false;

            report += `8. PERICARDIO\n`;
            if (!pePresente) {
                report += `Libre, sin derrames. No se observan engrosamientos.\n`;
            } else {
                const peSizeVal = document.getElementById('pe_tamano').value;
                const peSize = parseFloat(peSizeVal) || 0;
                const peLocEl = document.getElementById('pe_ubicacion');
                const peLoc = peLocEl ? peLocEl.options[peLocEl.selectedIndex].text : 'No especificado';

                let peGrade = 'Leve';
                if (peSize >= 20) peGrade = 'Severo';
                else if (peSize >= 10) peGrade = 'Moderado';

                report += `Se observa derrame pericárdico ${peGrade} de distribución ${peLoc}, con una separación máxima de ${peSize} mm.\n`;

                // Alarm Signs Detail
                const alarms = [];
                if (document.getElementById('pe_colapso_ad').checked) alarms.push('Colapso sistólico de AD');
                if (document.getElementById('pe_colapso_vd').checked) alarms.push('Colapso diastólico de VD');
                if (document.getElementById('pe_variacion_flujo').checked) alarms.push('Variación respiratoria del flujo mitral >25%');
                if (document.getElementById('pe_vci_dilatada').checked) alarms.push('VCI dilatada sin colapso inspiratorio (Plétora)');

                if (alarms.length > 0) {
                    report += `Signos ecográficos sugestivos de taponamiento/compromiso hemodinámico: ${alarms.join(', ')}.\n`;
                }
            }

            // ========== CONCLUSIONES ==========
            report += `\nCONCLUSIONES\n`;

            let conclusionNum = 1;

            // 1. Rhythm and Conduction
            const ritmo = document.getElementById('ritmo').options[document.getElementById('ritmo').selectedIndex].text;
            const conduccion = document.getElementById('conduccion').options[document.getElementById('conduccion').selectedIndex].text;
            const conduccionValue = document.getElementById('conduccion').value;

            // Include conduction disorders in conclusions
            if (conduccionValue === 'normal') {
                report += `${conclusionNum}. ${ritmo}.\n`;
            } else {
                report += `${conclusionNum}. ${ritmo} con ${conduccion}.\n`;
            }
            conclusionNum++;

            // 2. LV Geometry and Function
            let viConclusion = '';
            let viSoloSujeto = false;
            // Cómo se engancha la motilidad a la frase del ventrículo. Null = con la
            // conjunción "y"/"e", que sólo funciona cuando antes hay un complemento al
            // que sumarse ("con hipertrofia excéntrica e hipoquinesia de…"). Detrás de
            // un sustantivo o de un adjetivo suelto la conjunción queda torpe y se usa
            // "con", que subordina en lugar de enumerar.
            let nexoMotilidad = null;

            // Geometry description
            const sexo = document.getElementById('sexo').value;
            const ddviNum = parseFloat(ddvi) || 0;
            const feviNum = parseFloat(fevi) || 0;
            const dilated = this.calc.isLVDilated(ddviNum, sexo);

            if (this.state.geometry) {
                if (this.state.geometry === 'Geometría Normal') {
                    if (dilated) {
                        viConclusion += `Ventrículo izquierdo dilatado con remodelado excéntrico`;
                    } else {
                        viConclusion += `Ventrículo izquierdo de diámetros y espesores conservados, con geometría ventricular normal`;
                    }
                } else {
                    viConclusion += `Ventrículo izquierdo con ${this.state.geometry.toLowerCase()}`;
                    if (dilated) viConclusion += ` y dilatación ventricular`;
                }
            } else {
                // No geometry data — use diameter alone
                if (dilated) {
                    viConclusion += `Ventrículo izquierdo dilatado`;
                    // "dilatado e hipoquinesia" une un adjetivo con un sustantivo
                    nexoMotilidad = ', con ';
                } else {
                    viConclusion += `Ventrículo izquierdo`;
                    // Acá la frase quedó en el sujeto, sin predicado: "Ventrículo
                    // izquierdo e hipoquinesia de los segmentos…" no se puede leer.
                    nexoMotilidad = ' con ';
                    viSoloSujeto = true;
                }
            }

            // Motilidad (Motor A) + territorio (Motor C), integrados en la frase del VI.
            // Es el único lugar del informe donde se describe la motilidad.
            if (this.motility) {
                const mot = this.motility.getMotilityTexts();
                if (mot.alterada && mot.descripcionMinuscula) {
                    if (nexoMotilidad) {
                        viConclusion += `${nexoMotilidad}${mot.descripcionMinuscula}`;
                        viSoloSujeto = false;   // ya tiene predicado
                    } else {
                        const primera = mot.descripcionMinuscula.split(' ')[0];
                        // "y" → "e" delante de i- / hi- (hipoquinesia, inferior…)
                        const conj = (primera.startsWith('i') || (primera.startsWith('hi') && !primera.startsWith('hie')))
                            ? 'e' : 'y';
                        viConclusion += ` ${conj} ${mot.descripcionMinuscula}`;
                    }
                    if (mot.territorio) viConclusion += `, ${mot.territorio}`;
                }
            }

            // Si no hubo nada que decir del ventrículo, "Ventrículo izquierdo." sería
            // una frase sin predicado: se omite y la conclusión arranca por la función
            // sistólica, que siempre se informa.
            viConclusion = viSoloSujeto ? '' : `${viConclusion}. `;

            // Asincronía septal por marcapasos o post-CRM: se informa acá porque la
            // sección del VI ya no lleva descripción de motilidad.
            const hasPacemakerConcl = document.getElementById('ant_marcapasos')?.checked;
            const hasCRMConcl       = document.getElementById('ant_crm')?.checked;
            if (hasPacemakerConcl || hasCRMConcl) {
                const causa = hasPacemakerConcl && hasCRMConcl
                    ? 'estimulación por marcapasos y post-operatorio de CRM'
                    : hasPacemakerConcl ? 'estimulación por marcapasos' : 'post-operatorio de CRM';
                viConclusion += `Movimiento asincrónico del septum interventricular secundario a ${causa}. `;
            }

            // Systolic function (ASE/EACVI Guidelines v14.9.2) — use parsed number
            if (sexo === 'M') {
                if (feviNum >= 52) {
                    viConclusion += `Función sistólica del VI conservada.`;
                } else if (feviNum >= 41) {
                    viConclusion += `Función sistólica del VI levemente deprimida (${fevi}%).`;
                } else if (feviNum >= 30) {
                    viConclusion += `Función sistólica del VI moderadamente deprimida (${fevi}%).`;
                } else {
                    viConclusion += `Función sistólica del VI severamente deprimida (${fevi}%).`;
                }
            } else {
                if (feviNum >= 54) {
                    viConclusion += `Función sistólica del VI conservada.`;
                } else if (feviNum >= 41) {
                    viConclusion += `Función sistólica del VI levemente deprimida (${fevi}%).`;
                } else if (feviNum >= 30) {
                    viConclusion += `Función sistólica del VI moderadamente deprimida (${fevi}%).`;
                } else {
                    viConclusion += `Función sistólica del VI severamente deprimida (${fevi}%).`;
                }
            }

            report += `${conclusionNum}. ${viConclusion}\n`;
            conclusionNum++;

            // 3. Diastolic Function (ALWAYS include, even if Indeterminado)
            if (this.state.diastolicResult) {
                const diastolicDesc = this.state.diastolicResult.description;

                // Simplify for conclusions
                if (this._diastolicaSinDatos()) {
                    // "Esperando datos Doppler..." es un texto de pantalla, no una conclusión
                    report += `${conclusionNum}. Función diastólica no valorable por datos insuficientes.\n`;
                } else if (diastolicDesc.includes('FA:') || diastolicDesc.includes('FA +')) {
                    report += `${conclusionNum}. ${diastolicDesc}\n`;
                } else if (diastolicDesc.includes('Normal')) {
                    report += `${conclusionNum}. Función Diastólica Normal. Presiones de llenado VI normales.\n`;
                } else if (diastolicDesc.includes('Grado III')) {
                    report += `${conclusionNum}. Disfunción Diastólica Grado III (Restrictivo). Presiones de llenado VI elevadas.\n`;
                } else if (diastolicDesc.includes('Grado II')) {
                    report += `${conclusionNum}. Disfunción Diastólica Grado II (Pseudonormal). Presiones de llenado VI elevadas.\n`;
                } else if (diastolicDesc.includes('Grado I')) {
                    report += `${conclusionNum}. Disfunción Diastólica Grado I. Presiones de llenado VI normales.\n`;
                } else {
                    // Pass description through to capture TRIV note and warnings
                    report += `${conclusionNum}. ${diastolicDesc}\n`;
                }
            } else {
                report += `${conclusionNum}. Función Diastólica Indeterminada (datos insuficientes).\n`;
            }
            conclusionNum++;

            // 4. Cardiac Output conclusion (only if data available)
            if (this.state.cardiacOutput) {
                const { sv, co, ci } = this.state.cardiacOutput;

                // Classify using Cardiac Index as primary (indexed to BSA = more meaningful)
                // Fallback to CO if no BSA
                let gcLabel = '';
                let gcDetail = `VS ${sv} ml`;
                if (co) gcDetail += `, GC ${co} L/min`;
                if (ci) gcDetail += `, IC ${ci} L/min/m²`;

                if (ci) {
                    if (ci < 2.2)       gcLabel = 'Bajo gasto cardíaco severo';
                    else if (ci < 2.5)  gcLabel = 'Bajo gasto cardíaco';
                    else if (ci <= 4.0) gcLabel = 'Gasto cardíaco conservado';
                    else                gcLabel = 'Estado hiperdinámico';
                } else if (co) {
                    if (co < 4.0)       gcLabel = 'Bajo gasto cardíaco';
                    else if (co <= 8.0) gcLabel = 'Gasto cardíaco conservado';
                    else                gcLabel = 'Estado hiperdinámico';
                } else {
                    gcLabel = `Volumen sistólico ${sv < 60 ? 'reducido' : sv <= 100 ? 'conservado' : 'elevado'}`;
                }

                report += `${conclusionNum}. ${gcLabel} (${gcDetail})`;
                if (dilated && ci && ci < 2.2) {
                    report += `, estimado por ecocardiografía y a correlacionar con la clínica (el VS puede subestimarse en VI severamente dilatado)`;
                }
                report += `.\n`;
                conclusionNum++;
            }

            // 5. LA dimensions with severity
            if (volAi > 48) {
                report += `${conclusionNum}. Aurícula izquierda severamente dilatada.\n`;
            } else if (volAi >= 42) {
                report += `${conclusionNum}. Aurícula izquierda moderadamente dilatada.\n`;
            } else if (volAi >= 34) {
                report += `${conclusionNum}. Aurícula izquierda levemente dilatada.\n`;
            } else {
                report += `${conclusionNum}. Aurícula izquierda de dimensiones conservadas.\n`;
            }
            conclusionNum++;

            // Septum Interauricular (ASIA/FOP)
            if (document.getElementById('asia_check')?.checked) {
                const excursion = document.getElementById('asia_excursion').value;
                const shunt = document.getElementById('asia_shunt').value;

                if (excursion) {
                    if (parseFloat(excursion) >= 10) {
                        report += `${conclusionNum}. Se observa aneurisma del septum interauricular (ASIA) con una excursión máxima de ${excursion} mm.`;
                    } else {
                        report += `${conclusionNum}. Se observa septum interauricular hipermóvil con una excursión máxima de ${excursion} mm.`;
                    }

                    if (shunt !== 'no') {
                        report += ` Se evidencia paso de flujo/burbujas a través del septum (FOP).`;
                    } else {
                        report += ` No se observa pasaje de flujo a través del mismo por Doppler Color.`;
                    }
                    report += `\n`;
                    conclusionNum++;
                }
            }

            // 6. Prótesis Valvular
            if (hasProtesis && this.state.protAlert) {
                const pPosEl = document.getElementById('prot_posicion');
                const pPosText = pPosEl ? pPosEl.options[pPosEl.selectedIndex].text : '';
                report += `${conclusionNum}. Prótesis ${pPosText}: ${this.state.protAlert}.\n`;
                conclusionNum++;
            }

            // 7. Valvular pathology (if significant)
            if (!(hasProtesis && protPos === 'mitral') && (morfMitral.includes('Prolapso') || morfMitral.includes('Flail') || morfMitral.includes('Calcificación') || imGrado !== 'no' || emGrado !== 'no')) {
                if (morfMitral.includes('Prolapso') || morfMitral.includes('Flail')) {
                    report += `${conclusionNum}. ${morfMitral}`;
                    if (imGrado !== 'no' && imGrado !== 'minima') report += ` con insuficiencia mitral ${imGrado}`;
                    else if (imGrado === 'minima') report += ` con insuficiencia mitral mínima`;
                    report += `.\n`;
                    conclusionNum++;
                } else if (imGrado !== 'no' || emGrado !== 'no') {
                    let valvular = '';
                    if (imGrado === 'minima') {
                        valvular += `Insuficiencia mitral mínima`;
                    } else if (imGrado !== 'no') {
                        valvular += `Insuficiencia mitral ${imGrado}`;
                    }

                    if (emGrado !== 'no') {
                        if (valvular) valvular += ` y e`;
                        else valvular += `E`;
                        valvular += `stenosis mitral ${emGrado}`;
                    }
                    report += `${conclusionNum}. ${valvular}.\n`;
                    conclusionNum++;
                }
            }

            // Check for advanced IAo conclusion (v14.1)
            let iaoAdv = window.aorticRegurgitationModule ? window.aorticRegurgitationModule.generateConclusion() : null;

            if (!(hasProtesis && protPos === 'aortica') && (morfAortica.includes('Bicúspide') || morfAortica.includes('Calcificación masiva') || eaGrado !== 'no' || iaGrado !== 'no' || iaoAdv)) {

                // Build the string
                let line = `${conclusionNum}. `;
                let hasContent = false;

                if (morfAortica.includes('Bicúspide')) {
                    line += `${morfAortica}`;
                    hasContent = true;
                    if (eaGrado === 'esclerosis') line += ` con esclerosis valvular aórtica`;
                    else if (eaGrado !== 'no') line += ` con estenosis ${eaGrado}`;

                    if (iaoAdv) {
                        if (eaGrado !== 'no') line += ` e ${iaoAdv.toLowerCase()}`;
                        else line += ` con ${iaoAdv.toLowerCase()}`;
                    } else if (iaGrado === 'minima') {
                        if (eaGrado !== 'no') line += ` e insuficiencia mínima`;
                        else line += ` con insuficiencia mínima`;
                    } else if (iaGrado !== 'no') {
                        if (eaGrado !== 'no') line += ` e insuficiencia ${iaGrado}`;
                        else line += ` con insuficiencia ${iaGrado}`;
                    }
                } else {
                    // Not bicuspid
                    let parts = [];
                    if (eaGrado === 'esclerosis') {
                         if (morfAortica.includes('Normal') || morfAortica.includes('Trivalva') || morfAortica.includes('Esclerosis') || morfAortica.includes('Esclerocalcificación')) {
                             line += `Esclerosis valvular aórtica`;
                         } else {
                             line += `${morfAortica} con esclerosis valvular aórtica`;
                         }
                         hasContent = true;
                    } else if (eaGrado !== 'no') {
                         parts.push(`Estenosis aórtica ${eaGrado}`);
                    }

                    if (iaoAdv) parts.push(iaoAdv);
                    else if (iaGrado === 'minima') parts.push(`Insuficiencia aórtica mínima`);
                    else if (iaGrado !== 'no') parts.push(`Insuficiencia aórtica ${iaGrado}`);

                    if (parts.length > 0) {
                        if (eaGrado === 'esclerosis') {
                             line += ` e ` + parts.join(' e ');
                        } else {
                             line += parts.join(' e ');
                             hasContent = true;
                        }
                    }
                }

                if (hasContent) {
                    if (!line.endsWith('.')) line += '.';
                    
                    // Asegurar que comience con mayúscula si la línea empieza con una letra minúscula
                    const textContent = line.substring(line.indexOf('.') + 2); // Get text after "N. "
                    if (textContent && textContent.length > 0) {
                        const firstChar = textContent.charAt(0);
                        if (firstChar === firstChar.toLowerCase() && firstChar.toUpperCase() !== firstChar.toLowerCase()) {
                             const capitalized = textContent.charAt(0).toUpperCase() + textContent.slice(1);
                             line = `${line.substring(0, line.indexOf('.') + 2)}${capitalized}`;
                        }
                    }

                    report += `${line}\n`;
                    conclusionNum++;
                }
            }

            // 6. Aortic root/ascending aorta dilation
            if (sc) {
                const sexo = document.getElementById('sexo').value;

                let aorticDilations = [];

                // Check aortic root with severity (thresholds in cm/m²)
                if (aoRaiz) {
                    const aoRaizIndexed = aoRaiz / sc / 10; // Convert to cm/m²
                    const rootLimit = sexo === 'M' ? 2.15 : 2.11; // cm/m²
                    if (aoRaizIndexed > rootLimit) {
                        // Conservative thresholds: Leve >LSN-2.5, Moderada 2.5-3.0, Severa >3.0 cm/m²
                        let severity;
                        if (aoRaizIndexed > 3.0) {
                            severity = 'severa';
                        } else if (aoRaizIndexed >= 2.5) {
                            severity = 'moderada';
                        } else {
                            severity = 'leve';
                        }
                        aorticDilations.push({ type: 'raíz aórtica', severity: severity });
                    }
                }

                // Check ascending aorta with severity (thresholds in cm/m²)
                if (aoAsc) {
                    const aoAscIndexed = aoAsc / sc / 10; // Convert to cm/m²
                    const ascLimit = sexo === 'M' ? 2.11 : 2.03; // cm/m²
                    if (aoAscIndexed > ascLimit) {
                        // Conservative thresholds: Leve >LSN-2.5, Moderada 2.5-3.0, Severa >3.0 cm/m²
                        let severity;
                        if (aoAscIndexed > 3.0) {
                            severity = 'severa';
                        } else if (aoAscIndexed >= 2.5) {
                            severity = 'moderada';
                        } else {
                            severity = 'leve';
                        }
                        aorticDilations.push({ type: 'aorta ascendente', severity: severity });
                    }
                }

                if (aorticDilations.length > 0) {
                    // Find worst severity
                    const severities = ['leve', 'moderada', 'severa'];
                    const maxSeverity = aorticDilations.reduce((max, dil) => {
                        const idx = severities.indexOf(dil.severity);
                        return idx > severities.indexOf(max) ? dil.severity : max;
                    }, 'leve');

                    // Build text
                    const types = aorticDilations.map(d => d.type).join(' y ');
                    report += `${conclusionNum}. Dilatación ${maxSeverity} de ${types}.\n`;
                    conclusionNum++;
                }
            }

            // 7. Right Cavities & HTP Description (Merged)
            let rightCavitiesText = '';

            // A. Dilation (Conclusions)
            if (adArea > 0 || vdBasal > 0) {
                // If specific measurements are present, use the rigorous logic
                if (adArea > 18) {
                    let adSeverity = 'leve';
                    if (adArea > 30) adSeverity = 'severa';
                    else if (adArea >= 25) adSeverity = 'moderada';
                    rightCavitiesText += `Dilatación auricular derecha ${adSeverity}`;
                }

                if (vdBasal > 41) {
                    let vdSeverity = 'leve';
                    if (vdBasal > 50) vdSeverity = 'severa';
                    else if (vdBasal >= 46) vdSeverity = 'moderada';

                    if (rightCavitiesText) rightCavitiesText += ' y ';
                    rightCavitiesText += `ventrículo derecho dilatado ${vdSeverity}`;
                }
            } else if (adEstado === 'dilatada' || vdEstado === 'dilatado') {
                if (adEstado === 'dilatada') rightCavitiesText += `Dilatación auricular derecha leve-moderada`;
                if (vdEstado === 'dilatado') {
                    if (rightCavitiesText) rightCavitiesText += ' y ';
                    rightCavitiesText += `ventrículo derecho dilatado`;
                }
            }

            // B. HTP Signs & PSAP Details
            let htpDetails = [];
            const psap = this.state.psap;

            if (htpSeptum) htpDetails.push('movimiento septal paradojal');
            if (htpPulmonar) htpDetails.push('dilatación tronco pulmonar');

            // PAAT
            const paatVal = document.getElementById('paat').value;
            const paatNum = parseFloat(paatVal);
            if (paatVal && paatNum < 100) htpDetails.push(`tiempo aceleración pulmonar corto (${paatVal} ms)`);

            // Combine Texts
            if (rightCavitiesText || htpDetails.length > 0) {
                let fullDesc = rightCavitiesText;
                if (htpDetails.length > 0) {
                    if (fullDesc) fullDesc += '. ';
                    fullDesc += `Signos indirectos de HTP: ${htpDetails.join(', ')}`;
                }

                if (fullDesc) {
                    report += `${conclusionNum}. Cavidades Derechas: ${fullDesc}.\n`;
                    conclusionNum++;
                }
            }

            // 8. HTP Conclusion (Probability Only)
            const itGradoVal = document.getElementById('it_grado')?.value;
            if (itGradoVal === 'no_valorable') {
                report += `${conclusionNum}. IT no valorable, no permite estimar PSAP.\n`;
                conclusionNum++;
            } else if (this.state.psap > 0 || htpDetails.length > 0) {
                const htpResult = this.calculateHTPProbability();
                report += `${conclusionNum}. Probabilidad Ecocardiográfica de Hipertensión Pulmonar ${htpResult.probability.toUpperCase()}.\n`;
                conclusionNum++;
            }

            // 7. RV dysfunction if present
            if (tapse < 16) {
                report += `${conclusionNum}. Disfunción del ventrículo derecho.\n`;
                conclusionNum++;
            }

            // 7. PERICARDIO (Conclusion Only - Summary)
            if (pePresente) {
                const peSizeVal = document.getElementById('pe_tamano').value;
                const peSize = parseFloat(peSizeVal) || 0;
                const peLocEl = document.getElementById('pe_ubicacion');
                const peLoc = peLocEl ? peLocEl.options[peLocEl.selectedIndex].text : 'No especificado';

                let peGrade = 'Leve';
                if (peSize >= 20) peGrade = 'Severo';
                else if (peSize >= 10) peGrade = 'Moderado';

                // Check alarms for hemodynamic compromise
                let compromise = false;
                if (document.getElementById('pe_colapso_ad').checked ||
                    document.getElementById('pe_colapso_vd').checked ||
                    document.getElementById('pe_variacion_flujo').checked ||
                    document.getElementById('pe_vci_dilatada').checked) {
                    compromise = true;
                }
                report += `${conclusionNum}. Derrame pericárdico ${peGrade} ${compromise ? 'con' : 'sin'} compromiso hemodinámico.\n`;
                conclusionNum++;
            }

            // 9. Antecedentes Clínicos (REMOVED from report text, kept in Dataset)
            //Logic removed as per user request to only keep in dataset

            // Append doctor signature if configured
            if (window.GoogleSync) {
                const firma = GoogleSync.getFirma();
                if (firma) report += '\n\n' + firma;
            }

            // Narrative mode: replace full body with compact header + narrative conclusion
            if (this.reportMode === 'narrativo') {
                report = this._buildCompactHeader() + this._buildNarrativeConclusion();
                if (window.GoogleSync) {
                    const firma = GoogleSync.getFirma();
                    if (firma) report += '\n\n' + firma;
                }
            }

            // Display report
            document.getElementById('resultado').value = report;
            this._acceptCurrentReport(false);
            return true;

        } catch (error) {
            console.error('Error generating report:', error);
            alert('Error al generar el informe: ' + error.message);
            return false;
        }
    }


    /** Mantiene sólo índices que la app inyectó; una edición manual deja de seguirlos. */
    _registerIndexedMeasurement(id, calculate) {
        this._indexedMeasurements.set(id, { calculate, value: String(document.getElementById(id).value) });
    }

    _refreshIndexedMeasurements() {
        for (const [id, source] of this._indexedMeasurements) {
            const field = document.getElementById(id);
            if (!field || String(field.value) !== source.value) {
                this._indexedMeasurements.delete(id);
                continue;
            }
            field.value = this.state.bsa > 0 ? source.calculate(this.state.bsa) ?? '' : '';
            source.value = String(field.value);
        }
    }

    /** Instantánea de entradas del estudio, independiente de los displays calculados. */
    _getStudySnapshot() {
        const excluded = new Set(['institucion', 'resultado', 'preset_selector', 'diastole_text_hidden', 'ai_calc_mode', 'it_pisa_radio', 'it_pisa_va', 'it_vti']);
        const fields = [...document.querySelectorAll('.container input[id], .container select[id], .container textarea[id]')]
            .filter(el => !excluded.has(el.id) && !el.readOnly && el.type !== 'file' && el.type !== 'hidden' &&
                !el.id.endsWith('_display') && !el.id.endsWith('_disp') &&
                !/^(cont_|pisa_|lanus_)/.test(el.id))
            .map(el => [el.id, el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value]);
        return JSON.stringify({ fields, segments: this.motility?.state || null,
            pattern: this.motility?.pattern || 'none', firma: window.GoogleSync?.getFirma?.() || '' });
    }

    _initReportTracking() {
        this._lastStudySnapshot = this._getStudySnapshot();
        document.getElementById('resultado')?.addEventListener('input', () => {
            this.reportEdited = true;
            this._reportTextRevision++;
            // Una edición tras cambios pendientes no los da por revisados.
            if (this._reportSnapshot === null) this._reportSnapshot = this._getStudySnapshot();
            this._updateReportStatus();
        });
        const root = document.querySelector('.container');
        const changed = event => {
            const id = event.target.id;
            // Una edición de autoría propia deja de seguir el cálculo inyectado, aun si se deshace.
            if (event.type === 'input') this._indexedMeasurements.delete(id);
            const preview = id.startsWith('cont_') ? 'cont_result' : id.startsWith('pisa_') ? 'pisa_result' : id.startsWith('lanus_') ? 'lanus_result' : null;
            if (preview) document.getElementById(preview).innerHTML = '';
            if (id !== 'resultado') this._trackStudyChanges();
        };
        root?.addEventListener('input', changed);
        root?.addEventListener('change', changed);
        // También detecta inyecciones de minicalculadoras que asignan .value sin eventos.
        root?.addEventListener('click', () => queueMicrotask(() => this._trackStudyChanges()));
        this.motility?.addListener(() => this._trackStudyChanges());
    }

    _trackStudyChanges() {
        const snapshot = this._getStudySnapshot();
        if (snapshot !== this._lastStudySnapshot) {
            this._studyRevision++;
            this._lastStudySnapshot = snapshot;
        }
        this._updateReportStatus();
    }

    _isReportStale() {
        return this._reportSnapshot !== this._getStudySnapshot();
    }

    _updateReportStatus() {
        const status = document.getElementById('report_status');
        if (!status) return;
        const stale = !!document.getElementById('resultado')?.value.trim() && this._isReportStale();
        status.hidden = !stale;
        status.textContent = !stale ? '' : this.reportEdited
            ? 'Informe pendiente de revisión: cambiaron datos después de editar el texto. Antes de copiar o guardar podrás regenerarlo, conservarlo como revisado o cancelar.'
            : 'Hay cambios en los datos. El informe se actualizará antes de copiar o guardar.';
    }

    _acceptCurrentReport(edited) {
        this.reportEdited = edited;
        this._reportSnapshot = this._getStudySnapshot();
        this._reportTextRevision++;
        this._updateReportStatus();
    }

    /** No cambia el envío: sólo prepara texto y mediciones de la misma revisión. */
    async _ensureReportCurrent() {
        this.calculateNow();
        const text = document.getElementById('resultado').value;
        if (!text.trim() || !this.reportEdited && this._isReportStale()) {
            return this.generateReport({ confirmEdits: false });
        }
        if (!this._isReportStale()) return true;

        const review = { study: this._getStudySnapshot(), text, revision: this._reportTextRevision };
        const choice = await this._resolveReportConflict();
        this._trackStudyChanges();
        if (choice === 'cancel') return false;
        if (review.study !== this._getStudySnapshot() || review.text !== document.getElementById('resultado').value ||
            review.revision !== this._reportTextRevision) {
            this.showToast('Los datos o el texto volvieron a cambiar. Revisá el informe antes de copiar o guardar.');
            return false;
        }
        if (choice === 'regenerate') return this.generateReport({ confirmEdits: false });
        if (choice === 'keep') {
            this._acceptCurrentReport(true);
            return true;
        }
        return false;
    }

    _resolveReportConflict() {
        if (this._reportConflictPromise) return this._reportConflictPromise;
        this._reportConflictPromise = new Promise(resolve => {
            const dialog = document.createElement('dialog');
            dialog.id = 'report-conflict-dialog';
            dialog.setAttribute('aria-labelledby', 'report-conflict-title');
            dialog.className = 'report-conflict-dialog';
            dialog.innerHTML = `
                <h3 id="report-conflict-title" style="margin-bottom:.75rem;">Revisar informe antes de continuar</h3>
                <p style="margin-bottom:.75rem;">Cambiaron los datos después de editar el texto. Regenerar reemplaza tus ediciones con un informe de los datos actuales.</p>
                <p style="margin-bottom:1rem;">Si ya revisaste el texto con esos cambios, podés conservarlo. Cancelar no copia ni prepara el guardado y mantiene tu trabajo.</p>
                <div style="display:flex;gap:.5rem;flex-wrap:wrap;">
                    <button type="button" class="btn btn-primary" data-decision="regenerate">Regenerar informe</button>
                    <button type="button" class="btn btn-success" data-decision="keep">Conservar texto revisado</button>
                    <button type="button" class="btn btn-secondary" data-decision="cancel">Cancelar</button>
                </div>`;
            const finish = choice => { dialog.remove(); resolve(choice); };
            dialog.querySelectorAll('[data-decision]').forEach(button => {
                button.addEventListener('click', () => finish(button.dataset.decision));
            });
            dialog.addEventListener('cancel', event => { event.preventDefault(); finish('cancel'); });
            document.body.appendChild(dialog);
            dialog.showModal();
        }).finally(() => { this._reportConflictPromise = null; });
        return this._reportConflictPromise;
    }

    /**
     * Copy report to clipboard (Modern Clipboard API)
     */
    async copyReport() {
        if (!await this._ensureReportCurrent()) return;
        const reportText = document.getElementById('resultado').value;

        if (!reportText || reportText.trim() === '') {
            alert('⚠️ Primero debe generar el informe');
            return;
        }

        try {
            await navigator.clipboard.writeText(reportText);
            this.showToast('✅ Informe copiado al portapapeles');
        } catch (err) {
            // Fallback for older browsers
            const textarea = document.getElementById('resultado');
            textarea.select();
            document.execCommand('copy');
            this.showToast('✅ Informe copiado');
        }
    }

    /**
     * Switch between 'lista' and 'narrativo' report modes
     */
    /**
     * Apply a clinical preset — fills typical values for common scenarios
     */
    applyPreset(name) {
        const preset = window.PresetStore?.get(name);
        if (!preset) return;

        const set = (id, val) => {
            const el = document.getElementById(id);
            if (!el) return;
            if (el.type === 'checkbox') { el.checked = !!val; el.dispatchEvent(new Event('change', { bubbles: true })); return; }
            // Los presets pueden traer valores fuera de los límites del input
            const prevMin = el.min, prevMax = el.max;
            el.removeAttribute('min'); el.removeAttribute('max');
            el.value = val;
            if (prevMin) el.min = prevMin;
            if (prevMax) el.max = prevMax;
            el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
        };

        // Todo el estudio anterior vuelve a su estado de carga de página antes de
        // aplicar el preset. Sin esto sobrevivían los checkboxes (derrame, ASIA) y los
        // parámetros sueltos (VC, ORE, Vmax…), invisibles hasta que el estudio nuevo
        // activaba la sección, y aparecían en el informe de otro paciente.
        this._resetStudyFields();
        if (this.motility) this.motility.reset();

        // Campos que arrastran del estudio anterior y deben volver a su base
        ['ant_hta','ant_isquemia','ant_crm','ant_epoc','ant_fa','ant_marcapasos','ant_dm','ant_irc',
         'ant_valvulopatia','ant_atc','ant_rva','ant_rvm'].forEach(id => set(id, false));
        set('motilidad_global', 'conservada');
        set('vd_estado', 'normal');
        set('ad_estado', 'normal');
        set('vd_basal', '');
        set('ad_area', '');
        set('ant_libre', '');

        // Datos del paciente: sólo se completan si están vacíos. Un preset describe el
        // estudio, no reemplaza a la persona que ya cargaste.
        const demo = window.PACIENTE_DEMO?.[name] || {};
        (window.CAMPOS_PACIENTE || []).forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const vacio = !el.value || String(el.value).trim() === '';
            if (vacio && demo[id] !== undefined) set(id, demo[id]);
        });

        Object.entries(preset.campos || {}).forEach(([id, val]) => {
            if (id === 'pattern-selector') return;   // se aplica abajo, por API
            set(id, val);
        });

        // El patrón se aplica llamando al controlador y no escribiendo el <select>:
        // los patrones territoriales (DA/CD/Cx) salieron del selector y ahora son
        // botones, así que asignar el valor dejaría al select vacío y el preset no
        // marcaría ningún segmento.
        const patron = preset.campos?.['pattern-selector'];
        if (patron && this.motility) {
            const sel = document.getElementById('pattern-selector');
            if (sel && [...sel.options].some(o => o.value === patron)) sel.value = patron;
            this.motility.setPattern(patron);
        }

        this.calculateAll();
        this._trackStudyChanges();
        this.showToast(`Preset "${preset.label || name.replace(/_/g, ' ')}" aplicado`);
    }

    /**
     * ¿La diastólica quedó indeterminada porque faltan mediciones (E, A o e')?
     * Es distinto de "indeterminada por criterios contrapuestos", donde los datos
     * están pero discrepan entre sí. El cálculo marca la falta de datos con el texto
     * de pantalla "Esperando datos Doppler...".
     */
    _diastolicaSinDatos() {
        const dr = this.state.diastolicResult;
        return !!dr && dr.grade === 'Indeterminado' && /^Esperando datos/i.test(dr.description || '');
    }

    /**
     * Devuelve todos los campos del estudio a su valor de carga de página, sin tocar
     * los datos del paciente. A diferencia de resetAll no recarga la página, así el
     * preset puede aplicarse a continuación.
     *
     * Se restaura el valor POR DEFECTO del HTML (defaultValue / defaultChecked /
     * defaultSelected) y no un vacío, porque varios selects arrancan con una opción
     * que no es la primera.
     */
    _resetStudyFields({ todo = false } = {}) {
        this._indexedMeasurements.clear();
        // Con todo=true (Borrar todo) también vuelven los datos del paciente y el
        // informe. Los modales quedan afuera: tienen configuración, no estudio.
        const conservar = new Set(todo ? [] : [
            ...(window.CAMPOS_PACIENTE || []),
            'paciente_id', 'resultado', 'preset_selector',
        ]);

        const campos = [...document.querySelectorAll('input, select, textarea')].filter(el =>
            el.id && !conservar.has(el.id) && el.type !== 'file' &&
            !['institucion', 'institucion_nombre'].includes(el.id) && // es del día de trabajo, no del estudio
            !el.closest('.modal, dialog, #undo-reset'));

        const restaurar = el => {
            if (el.type === 'checkbox' || el.type === 'radio') {
                if (el.checked === el.defaultChecked) return false;
                el.checked = el.defaultChecked;
            } else if (el.tagName === 'SELECT') {
                const idx = [...el.options].findIndex(o => o.defaultSelected);
                const destino = idx >= 0 ? idx : 0;
                if (el.selectedIndex === destino) return false;
                el.selectedIndex = destino;
            } else {
                if (el.value === el.defaultValue) return false;
                el.value = el.defaultValue;
            }
            return true;
        };

        // Primero se ponen TODOS los valores y después se avisa a los módulos: si se
        // avisara campo por campo, un módulo que gradúa solo (p. ej. IM por VC) vuelve
        // a escribir un campo ya restaurado con datos que todavía no se borraron. Por
        // la misma razón se repite hasta que nada cambie (tope de 3 vueltas).
        for (let vuelta = 0; vuelta < 3; vuelta++) {
            const cambiados = campos.filter(restaurar);
            if (!cambiados.length) break;
            // Sólo se notifica lo que cambió: así los módulos que escuchan (secciones
            // que se muestran u ocultan, badges de severidad) quedan sincronizados.
            cambiados.forEach(el => {
                const evento = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio')
                    ? 'change' : 'input';
                el.dispatchEvent(new Event(evento, { bubbles: true }));
            });
        }
    }

    /**
     * Campos que un preset guarda del formulario actual: todo lo que describe el estudio,
     * excluyendo los datos del paciente y los valores calculados por la app.
     */
    _camposDePreset() {
        const excluidos = new Set([
            ...(window.CAMPOS_PACIENTE || []),
            'paciente_id', 'fecha', 'ant_libre', 'resultado',
        ]);
        const campos = {};
        document.querySelectorAll('input, select, textarea').forEach(el => {
            const id = el.id;
            if (!id || excluidos.has(id)) return;
            if (el.disabled || el.readOnly) return;          // displays calculados
            if (id.endsWith('_display') || id.endsWith('_disp')) return;
            if (el.type === 'checkbox') {
                if (el.checked) campos[id] = true;
            } else if (el.type === 'radio') {
                if (el.checked) campos[id] = el.value;
            } else if (el.value !== '' && el.value != null) {
                const num = parseFloat(el.value);
                campos[id] = (!isNaN(num) && String(num) === String(el.value).trim()) ? num : el.value;
            }
        });
        return campos;
    }

    /** Guarda el estado actual del formulario como preset (nuevo o sobrescribiendo uno) */
    guardarPresetActual(nombre, label) {
        const existente = window.PresetStore.get(nombre);
        window.PresetStore.guardar(nombre, {
            label:  label || existente?.label || nombre,
            grupo:  existente?.grupo  || 'propio',
            titulo: existente?.titulo || `Preset propio: ${label || nombre}`,
            campos: this._camposDePreset(),
        });
        this.renderPresetSelector();
        this.showToast(`💾 Preset "${label || nombre}" guardado con los valores actuales`);
    }

    /** Dibuja el desplegable de presets a partir de los presets efectivos */
    renderPresetSelector() {
        const sel = document.getElementById('preset_selector');
        if (!sel || !window.PresetStore) return;

        const previo = sel.value;
        const todos = window.PresetStore.getAll();
        const grupos = {
            normal: 'Sin patología estructural',
            leve:   'Patología leve / moderada',
            severo: 'Patología significativa',
            propio: 'Mis presets',
        };

        sel.innerHTML = '<option value="">Elegir preset…</option>';
        Object.entries(grupos).forEach(([grupo, titulo]) => {
            const delGrupo = Object.entries(todos).filter(([, p]) => (p.grupo || 'propio') === grupo);
            if (!delGrupo.length) return;
            const og = document.createElement('optgroup');
            og.label = titulo;
            delGrupo.forEach(([nombre, p]) => {
                const opt = document.createElement('option');
                opt.value = nombre;
                opt.textContent = window.PresetStore.esPersonalizado(nombre) ? `${p.label} ✏️` : p.label;
                opt.title = p.titulo || '';
                og.appendChild(opt);
            });
            sel.appendChild(og);
        });
        if (todos[previo]) sel.value = previo;
    }

    /** Modal de administración de presets */
    showPresetManager() {
        document.getElementById('preset-manager-modal')?.remove();
        const seleccionado = document.getElementById('preset_selector')?.value || '';

        const modal = document.createElement('div');
        modal.id = 'preset-manager-modal';
        modal.className = 'app-modal-backdrop';
        modal.innerHTML = `
            <div class="app-modal-panel">
                <h3 style="margin:0 0 .25rem;">Administrar presets</h3>
                <p style="margin:0 0 1rem;font-size:.85rem;opacity:.75;">
                    Los presets guardan el estudio, nunca los datos del paciente (sexo, edad, peso y altura).
                </p>

                <label style="display:block;font-size:.85rem;font-weight:600;margin-bottom:.25rem;">Preset</label>
                <select id="pm_preset" style="width:100%;padding:.45rem;margin-bottom:1rem;border:1px solid var(--color-border,#ccc);border-radius:6px;"></select>

                <div style="border:1px solid var(--color-border,#ddd);border-radius:8px;padding:.85rem;margin-bottom:.85rem;">
                    <strong style="font-size:.9rem;">Guardar el formulario actual</strong>
                    <p style="margin:.35rem 0 .6rem;font-size:.8rem;opacity:.75;">
                        Toma todos los valores cargados ahora y los guarda en el preset elegido arriba.
                    </p>
                    <button id="pm_sobrescribir" class="btn-secondary" style="width:100%;">💾 Sobrescribir el preset elegido</button>
                </div>

                <div style="border:1px solid var(--color-border,#ddd);border-radius:8px;padding:.85rem;margin-bottom:.85rem;">
                    <strong style="font-size:.9rem;">Crear un preset nuevo</strong>
                    <input id="pm_nuevo_nombre" placeholder="Nombre, ej: Control post-TAVI"
                           style="width:100%;padding:.45rem;margin:.5rem 0;border:1px solid var(--color-border,#ccc);border-radius:6px;">
                    <button id="pm_crear" class="btn-secondary" style="width:100%;">➕ Crear con los valores actuales</button>
                </div>

                <div style="border:1px solid var(--color-border,#ddd);border-radius:8px;padding:.85rem;margin-bottom:.85rem;">
                    <strong style="font-size:.9rem;">Restaurar o eliminar</strong>
                    <p id="pm_restaurar_info" style="margin:.35rem 0 .6rem;font-size:.8rem;opacity:.75;"></p>
                    <button id="pm_restaurar" class="btn-secondary" style="width:100%;">↩️ Restaurar / eliminar</button>
                </div>

                <div style="border:1px solid var(--color-border,#ddd);border-radius:8px;padding:.85rem;margin-bottom:1rem;">
                    <strong style="font-size:.9rem;">Respaldo</strong>
                    <p style="margin:.35rem 0 .6rem;font-size:.8rem;opacity:.75;">
                        Tus presets viven en este navegador. Si limpiás los datos de navegación se pierden:
                        exportalos para tener copia o llevarlos a otra computadora.
                    </p>
                    <div style="display:flex;gap:.5rem;">
                        <button id="pm_exportar" class="btn-secondary" style="flex:1;">⬇️ Exportar</button>
                        <button id="pm_importar" class="btn-secondary" style="flex:1;">⬆️ Importar</button>
                        <input type="file" id="pm_archivo" accept="application/json,.json" style="display:none;">
                    </div>
                </div>

                <button id="pm_cerrar" class="btn-secondary" style="width:100%;">Cerrar</button>
            </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

        // Poblar el selector del modal reutilizando el desplegable principal
        const pmSel = modal.querySelector('#pm_preset');
        const todos = window.PresetStore.getAll();
        Object.entries(todos).forEach(([nombre, p]) => {
            const opt = document.createElement('option');
            opt.value = nombre;
            opt.textContent = window.PresetStore.esPersonalizado(nombre) ? `${p.label} ✏️ (modificado)` : p.label;
            pmSel.appendChild(opt);
        });
        if (todos[seleccionado]) pmSel.value = seleccionado;

        const actualizarInfo = () => {
            const nombre = pmSel.value;
            const info = modal.querySelector('#pm_restaurar_info');
            const btn  = modal.querySelector('#pm_restaurar');
            if (!window.PresetStore.esPersonalizado(nombre)) {
                info.textContent = 'Este preset está en sus valores originales, no hay nada que restaurar.';
                btn.disabled = true;
                btn.style.opacity = '.5';
            } else if (window.PresetStore.esDeFabrica(nombre)) {
                info.textContent = 'Modificado por vos. Se puede volver a los valores originales de la app.';
                btn.disabled = false;
                btn.style.opacity = '1';
                btn.textContent = '↩️ Restaurar valores originales';
            } else {
                info.textContent = 'Preset creado por vos. Esta acción lo elimina definitivamente.';
                btn.disabled = false;
                btn.style.opacity = '1';
                btn.textContent = '🗑️ Eliminar este preset';
            }
        };
        pmSel.addEventListener('change', actualizarInfo);
        actualizarInfo();

        modal.querySelector('#pm_sobrescribir').addEventListener('click', () => {
            const nombre = pmSel.value;
            const p = window.PresetStore.get(nombre);
            if (!confirm(`¿Guardar los valores del formulario actual en el preset "${p.label}"?`)) return;
            this.guardarPresetActual(nombre, p.label);
            modal.remove();
        });

        modal.querySelector('#pm_crear').addEventListener('click', () => {
            const label = modal.querySelector('#pm_nuevo_nombre').value.trim();
            if (!label) { alert('Poné un nombre para el preset nuevo.'); return; }
            const clave = 'propio_' + label.toLowerCase()
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
            if (window.PresetStore.get(clave) && !confirm(`Ya existe un preset con ese nombre. ¿Sobrescribirlo?`)) return;
            this.guardarPresetActual(clave, label);
            modal.remove();
        });

        modal.querySelector('#pm_restaurar').addEventListener('click', () => {
            const nombre = pmSel.value;
            const esFabrica = window.PresetStore.esDeFabrica(nombre);
            const p = window.PresetStore.get(nombre);
            const msg = esFabrica
                ? `¿Devolver "${p.label}" a sus valores originales? Se pierden tus cambios sobre este preset.`
                : `¿Eliminar definitivamente el preset "${p.label}"?`;
            if (!confirm(msg)) return;
            window.PresetStore.restaurar(nombre);
            this.renderPresetSelector();
            this.showToast(esFabrica ? '↩️ Preset restaurado' : '🗑️ Preset eliminado');
            modal.remove();
        });

        modal.querySelector('#pm_exportar').addEventListener('click', () => {
            const json = window.PresetStore.exportar();
            if (json === '{}') { alert('Todavía no tenés presets propios ni modificados para exportar.'); return; }
            const blob = new Blob([json], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `presets-ecodoppler-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(a.href);
            this.showToast('⬇️ Presets exportados');
        });

        const archivo = modal.querySelector('#pm_archivo');
        modal.querySelector('#pm_importar').addEventListener('click', () => archivo.click());
        archivo.addEventListener('change', async () => {
            const f = archivo.files?.[0];
            if (!f) return;
            try {
                const n = window.PresetStore.importar(await f.text());
                this.renderPresetSelector();
                this.showToast(`⬆️ ${n} preset(s) importados`);
                modal.remove();
            } catch (err) {
                alert(`No se pudo importar: ${err.message}`);
            }
        });

        modal.querySelector('#pm_cerrar').addEventListener('click', () => modal.remove());
    }

    async setReportMode(mode) {
        if (mode === this.reportMode) return;
        const previous = this.reportMode;
        this.reportMode = mode;
        const current = document.getElementById('resultado').value;
        if (current.trim() && !await this.generateReport()) this.reportMode = previous;
        document.getElementById('mode_lista')?.classList.toggle('mode-btn-active', this.reportMode === 'lista');
        document.getElementById('mode_narrativo')?.classList.toggle('mode-btn-active', this.reportMode === 'narrativo');
    }

    /**
     * Características del jet regurgitante (dirección y número) para una válvula dada.
     * `valvula` es 'im' | 'iao' | 'it'.
     *
     * Devuelve { descripcion, advertencia }:
     *  - descripcion: cláusula para encadenar a la oración de la insuficiencia.
     *  - advertencia: oración aparte con la limitación metodológica que impone el hallazgo.
     *    Un jet excéntrico adherido a la pared pierde energía y el área color subestima la
     *    severidad; con más de un jet, la vena contracta y el PISA de uno solo la subestiman.
     */
    _jetCaracteristicas(valvula) {
        const dir  = document.getElementById(`${valvula}_jet_direccion`)?.value || '';
        const num  = document.getElementById(`${valvula}_jet_numero`)?.value || '';
        if (!dir && !num) return { descripcion: '', advertencia: '' };

        const dirMap = {
            im: {
                central:       'jet central',
                exc_anterior:  'jet excéntrico dirigido hacia la pared anterior de la aurícula izquierda',
                exc_posterior: 'jet excéntrico dirigido hacia la pared posterior de la aurícula izquierda',
                exc_septal:    'jet excéntrico dirigido hacia el septum interauricular',
                exc_lateral:   'jet excéntrico dirigido hacia la pared lateral de la aurícula izquierda',
                coanda:        'jet excéntrico adherido a la pared auricular (efecto Coanda)',
            },
            iao: {
                central:    'jet central',
                exc_mitral: 'jet excéntrico dirigido hacia la valva mitral anterior',
                exc_septal: 'jet excéntrico dirigido hacia el septum interventricular',
                coanda:     'jet excéntrico adherido a la pared del tracto de salida (efecto Coanda)',
            },
            it: {
                central:     'jet central',
                exc_septal:  'jet excéntrico dirigido hacia el septum interauricular',
                exc_lateral: 'jet excéntrico dirigido hacia la pared lateral de la aurícula derecha',
                coanda:      'jet excéntrico adherido a la pared auricular (efecto Coanda)',
            },
        }[valvula] || {};

        const esExcentrico = dir && dir !== 'central';
        const esMultiple   = num === 'dos' || num === 'multiples';
        const numTexto     = num === 'dos' ? 'dos jets regurgitantes independientes'
                           : num === 'multiples' ? 'múltiples jets regurgitantes'
                           : '';

        // ── Descripción ──
        const partes = [];
        if (dirMap[dir]) partes.push(dirMap[dir]);
        if (numTexto)    partes.push(numTexto);
        else if (num === 'unico' && !dir) partes.push('jet regurgitante único');
        const descripcion = partes.length ? `, con ${partes.join(' y ')}` : '';

        // ── Advertencia metodológica ──
        const avisos = [];
        if (esExcentrico) {
            const base = dir === 'coanda'
                ? 'Por tratarse de un jet excéntrico adherido a la pared, la estimación por área color subestima la severidad'
                : 'Dada la excentricidad del jet, la valoración por área color resulta poco confiable';
            avisos.push(valvula === 'iao'
                ? `${base} y el ancho del jet respecto del TSVI no resulta aplicable, ponderándose los parámetros cuantitativos`
                : `${base}, por lo que se ponderan los parámetros cuantitativos`);
        }
        if (esMultiple) {
            avisos.push('Al tratarse de más de un jet, la vena contracta y el orificio regurgitante de uno solo subestiman la severidad global, que se estima por la suma de los volúmenes regurgitantes');
        }

        return { descripcion, advertencia: avisos.length ? avisos.join('. ') + '.' : '' };
    }

    /**
     * Versión para el modo lista de las características del jet: la descripción como
     * frase suelta más la advertencia metodológica, listas para concatenar.
     */
    _jetLineaLista(valvula) {
        const { descripcion, advertencia } = this._jetCaracteristicas(valvula);
        if (!descripcion && !advertencia) return '';
        let t = '';
        if (descripcion) {
            // "…, con jet central" → " Jet central." como oración propia
            const d = descripcion.replace(/^,\s*con\s+/, '');
            t += ` ${d.charAt(0).toUpperCase() + d.slice(1)}.`;
        }
        if (advertencia) t += ` ${advertencia}`;
        return t;
    }

    /**
     * Bloque "DATOS CLÍNICOS": antecedentes tildados redactados en prosa +
     * el texto libre del médico reproducido TEXTUALMENTE entre comillas.
     * El texto libre nunca se reinterpreta ni se expande: lo escrito es lo que se informa.
     * Devuelve '' si no hay antecedentes ni observaciones.
     */
    _buildDatosClinicos() {
        const c = id => document.getElementById(id)?.checked;

        const antecedentes = [
            c('ant_hta')          && 'hipertensión arterial',
            c('ant_isquemia')     && 'cardiopatía isquémica',
            c('ant_atc')          && 'angioplastia coronaria con colocación de stent',
            c('ant_crm')          && 'cirugía de revascularización miocárdica',
            c('ant_rva')          && 'recambio valvular aórtico',
            c('ant_rvm')          && 'recambio valvular mitral',
            c('ant_valvulopatia') && 'valvulopatía conocida',
            c('ant_fa')           && 'fibrilación auricular',
            c('ant_marcapasos')   && 'portación de marcapasos/CDI',
            c('ant_dm')           && 'diabetes mellitus',
            c('ant_irc')          && 'insuficiencia renal crónica',
            c('ant_epoc')         && 'enfermedad pulmonar obstructiva crónica',
        ].filter(Boolean);

        const obs = document.getElementById('ant_libre')?.value?.trim() || '';
        if (!antecedentes.length && !obs) return '';

        let t = 'DATOS CLÍNICOS: ';
        if (antecedentes.length) {
            const lista = antecedentes.length === 1
                ? antecedentes[0]
                : `${antecedentes.slice(0, -1).join(', ')} y ${antecedentes[antecedentes.length - 1]}`;
            t += `Paciente con antecedentes de ${lista}.`;
        }
        if (obs) {
            // Comillas tipográficas y sin punto duplicado si el médico ya lo puso
            const obsLimpio = obs.replace(/\s+/g, ' ').replace(/[.\s]+$/, '');
            t += `${antecedentes.length ? ' ' : ''}Se consigna: «${obsLimpio}».`;
        }
        return t;
    }

    /**
     * Build compact data header for Narrativo / IA report modes
     * Replaces the full 8-section body with 4 concise measurement lines
     */
    _buildCompactHeader() {
        const n  = id => parseFloat(document.getElementById(id)?.value) || null;
        const v  = id => document.getElementById(id)?.value || null;
        const pad = (label, width = 9) => label.padEnd(width);

        let h = '';

        // ── Title ──
        h += `ECOCARDIOGRAMA DOPPLER CARDÍACO\n`;
        h += `${'='.repeat(80)}\n`;

        // ── Patient data ──
        const peso = v('peso'), altura = v('altura');
        const sc   = document.getElementById('sc_display')?.value;
        const bmi  = document.getElementById('bmi_display')?.value;
        if (peso && altura) {
            h += bmi
                ? `Datos Físicos: Peso ${peso} kg | Altura ${altura} cm | SC ${sc} m² | IMC ${bmi}.\n`
                : `Datos Físicos: Peso ${peso} kg | Altura ${altura} cm | SC ${sc} m².\n`;
        }
        if (v('ventana') === 'si') h += `MALA VENTANA ACÚSTICA — limita la evaluación.\n`;

        const datosClinicos = this._buildDatosClinicos();
        if (datosClinicos) h += `${datosClinicos}\n`;

        // ── VI line ──
        const ddvi = n('ddvi'), dsvi = n('dsvi'), siv = n('siv'), pp = n('pp');
        const fevi = n('fevi');
        const masa = this.state.lvMassIndex > 0 ? Math.round(this.state.lvMassIndex) : null;
        const rwt  = this.state.rwt  > 0 ? this.state.rwt.toFixed(2) : null;
        const viParts = [];
        if (ddvi) viParts.push(`DD ${ddvi}mm`);
        if (dsvi) viParts.push(`DS ${dsvi}mm`);
        if (siv && pp) viParts.push(`SIV/PP ${siv}/${pp}mm`);
        if (masa) viParts.push(`Masa ${masa}g/m²`);
        if (rwt)  viParts.push(`RWT ${rwt}`);
        if (fevi) viParts.push(`FEy ${fevi}%`);
        if (this.motility) {
            const wmsi = parseFloat(this.motility.calculateWMSI?.());
            if (wmsi && wmsi > 1) viParts.push(`WMSI ${wmsi.toFixed(2)}`);
        }
        if (viParts.length) h += `${pad('VI:')}${viParts.join(' | ')}\n`;

        // La motilidad ya no se describe acá: se informa una sola vez, integrada en la
        // frase del ventrículo izquierdo de la impresión diagnóstica. En el encabezado
        // queda sólo el WMSI, que es un dato de medición.

        // ── Doppler line ──
        const ritmoVal = v('ritmo');
        const isFA = ritmoVal === 'fa' || ritmoVal === 'flutter';
        const e = n('onda_e'), a = n('onda_a');
        const ePrime = n('onda_e_prime'), eeRatio = n('ee_ratio_display'), lavi = n('vol_ai');
        const dParts = [];
        if (e) dParts.push(`E ${e}cm/s`);
        if (a && !isFA) dParts.push(`A ${a}cm/s`);
        if (e && a && !isFA) dParts.push(`E/A ${(e / a).toFixed(2)}`);
        const tdN = n('td');
        if (tdN) dParts.push(`TD ${tdN}ms`);
        if (ePrime) dParts.push(`e' ${ePrime}cm/s`);
        if (eeRatio) dParts.push(`E/e' ${eeRatio}`);
        if (lavi)   dParts.push(`LAVI ${lavi}ml/m²`);
        const trivN = n('triv');
        if (trivN) dParts.push(`TRIV ${trivN}ms`);
        const larsN = n('diast_lars');
        if (larsN)  dParts.push(`LARS ${larsN}%`);
        const pvsdN = n('diast_pvsd');
        if (pvsdN)  dParts.push(`VP S/D ${pvsdN}`);
        if (dParts.length) h += `${pad('Doppler:')}${dParts.join(' | ')}\n`;

        // ── Cardiac output line ──
        if (this.state.cardiacOutput) {
            const gc = this.state.cardiacOutput;
            const gcParts = [`VS ${gc.sv}ml`];
            if (gc.co) gcParts.push(`GC ${gc.co}L/min`);
            if (gc.ci) gcParts.push(`IC ${gc.ci}L/min/m²`);
            h += `${pad('GC:')}${gcParts.join(' | ')}\n`;
        }

        // ── Aorta line ──
        const aoRaiz = n('ao_raiz'), aoAsc = n('ao_asc');
        const bsa = this.state.bsa || null;
        const aoParts = [];
        if (aoRaiz) {
            const idx = bsa ? ` (${(aoRaiz / 10 / bsa).toFixed(2)}cm/m²)` : '';
            aoParts.push(`Raíz ${aoRaiz}mm${idx}`);
        }
        if (aoAsc) {
            const idx = bsa ? ` (${(aoAsc / 10 / bsa).toFixed(2)}cm/m²)` : '';
            aoParts.push(`Asc ${aoAsc}mm${idx}`);
        }
        if (aoParts.length) h += `${pad('Ao:')}${aoParts.join(' | ')}\n`;

        // ── Right chambers + HTP line ──
        const tapse = n('tapse'), sPrima = n('s_prima_vd'), vdBasal = n('vd_basal');
        const itNoVal = v('it_grado') === 'no_valorable';
        const psap    = (!itNoVal && this.state.psap > 0) ? this.state.psap : null;
        const rParts  = [];
        const adAreaH = n('ad_area'), adAreaIdxH = n('ad_area_index');
        const vdMedioH = n('vd_medio'), vdLongH = n('vd_longitud');
        if (adAreaH) rParts.push(`AD ${adAreaH}cm²${adAreaIdxH ? ` (${adAreaIdxH}cm²/m²)` : ''}`);
        if (vdBasal) rParts.push(`VD basal ${vdBasal}mm`);
        if (vdMedioH) rParts.push(`VD medio ${vdMedioH}mm`);
        if (vdLongH)  rParts.push(`VD long ${vdLongH}mm`);
        if (tapse)   rParts.push(`TAPSE ${tapse}mm`);
        if (sPrima)  rParts.push(`S' ${sPrima}cm/s`);
        if (psap)    rParts.push(`PSAP ${psap}mmHg`);
        else if (itNoVal) rParts.push(`IT no valorable`);
        if (rParts.length) h += `${pad('Derechas:', 10)}${rParts.join(' | ')}\n`;

        // ── Ritmo line ──
        const ritmoMap = { sinusal: 'Ritmo Sinusal', fa: 'Fibrilación Auricular (FA)', flutter: 'Flutter Auricular' };
        let ritmoLine  = ritmoMap[ritmoVal] || 'Ritmo Sinusal';
        const condEl   = document.getElementById('conduccion');
        if (condEl?.value && condEl.value !== 'normal') {
            ritmoLine += ` | ${condEl.options[condEl.selectedIndex].text}`;
        }
        h += `${pad('Ritmo:')}${ritmoLine}\n`;

        h += '\n';
        return h;
    }

    /**
     * Build the narrative "IMPRESIÓN DIAGNÓSTICA" block
     * Called by generateReport() when reportMode === 'narrativo'
     * State must already be populated by calculateAll()
     */
    _buildNarrativeConclusion() {
        const fevi     = parseFloat(document.getElementById('fevi').value) || 0;
        const ddvi     = parseFloat(document.getElementById('ddvi').value) || 0;
        const sexo     = document.getElementById('sexo').value;
        const ritmo    = document.getElementById('ritmo').value;
        const condEl   = document.getElementById('conduccion');
        const volAi    = parseFloat(document.getElementById('vol_ai').value) || 0;
        const sc       = parseFloat(document.getElementById('sc_display').value) || 0;

        const eaGrado  = document.getElementById('ea_grado').value;
        const iaGrado  = document.getElementById('ia_grado').value;
        const imGrado  = document.getElementById('im_grado').value;
        const emGrado  = document.getElementById('em_grado').value;
        const morfMitral = document.getElementById('morf_mitral').value;

        const tapse    = parseFloat(document.getElementById('tapse').value) || 0;
        const velIt    = parseFloat(document.getElementById('vel_it').value) || 0;
        const adArea   = parseFloat(document.getElementById('ad_area').value) || 0;
        const vdBasal  = parseFloat(document.getElementById('vd_basal').value) || 0;
        const vdEstado = document.getElementById('vd_estado').value;
        const adEstado = document.getElementById('ad_estado').value;

        const mac      = document.getElementById('ctx_mac')?.checked;
        const bcri     = document.getElementById('ctx_bcri')?.checked;
        const pePresente = document.getElementById('pe_presente')?.checked;

        const paragraphs = [];

        // ── P1: Rhythm + LV (structure + motility + systolic — one connected sentence) ──
        const ritmoVal = document.getElementById('ritmo').value;
        const ritmoMap = { sinusal: 'ritmo sinusal', fa: 'Fibrilación Auricular (FA)', flutter: 'Flutter / Aleteo Auricular' };
        const ritmoLower = ritmoMap[ritmoVal] || document.getElementById('ritmo').options[document.getElementById('ritmo').selectedIndex].text.toLowerCase();
        const condAbbrMap = { 'bcri': 'BCRI', 'bcrd': 'BCRD', 'marcapasos': 'marcapasos' };
        let p1 = `En ${ritmoLower}`;
        if (condEl.value !== 'normal') {
            p1 += ` con ${condAbbrMap[condEl.value] || condEl.options[condEl.selectedIndex].text.toLowerCase()}`;
        }
        const hasDifferentGeometry = this.state.geometry && this.state.geometry !== 'Geometría Normal';
        const isDilated = this.calc.isLVDilated(ddvi, sexo);

        if (hasDifferentGeometry) {
            p1 += `, el ventrículo izquierdo presenta ${this.state.geometry.toLowerCase()}`;
            if (isDilated) p1 += ` con dilatación cavitaria`;
            const geomParams = [];
            if (this.state.lvMassIndex > 0) geomParams.push(`masa indexada ${Math.round(this.state.lvMassIndex)} g/m²`);
            if (this.state.rwt > 0) geomParams.push(`RWT ${this.state.rwt.toFixed(2)}`);
            if (geomParams.length) p1 += ` (${geomParams.join(', ')})`;
        } else if (isDilated) {
            p1 += `, el ventrículo izquierdo se encuentra dilatado con remodelado excéntrico`;
            const geomParams = [];
            if (this.state.lvMassIndex > 0) geomParams.push(`masa indexada ${Math.round(this.state.lvMassIndex)} g/m²`);
            if (this.state.rwt > 0) geomParams.push(`RWT ${this.state.rwt.toFixed(2)}`);
            if (geomParams.length) p1 += ` (${geomParams.join(', ')})`;
        } else {
            p1 += `, el ventrículo izquierdo presenta dimensiones y espesores parietales conservados`;
        }

        if (this.state.hypertensivePhenotype) {
            p1 += `, hallazgos que en conjunto con el índice de masa corporal sugieren un fenotipo hipertensivo concéntrico`;
        }

        const hasPacemaker = document.getElementById('ant_marcapasos')?.checked;
        const hasCRM       = document.getElementById('ant_crm')?.checked;

        // Motilidad (Motor A) y territorio (Motor C), integrados en la frase del
        // ventrículo: dimensiones → motilidad → territorio → función sistólica.
        if (this.motility) {
            const mot = this.motility.getMotilityTexts();
            if (mot.alterada) {
                p1 += `, con ${mot.descripcionMinuscula}`;
                // El territorio es una inferencia y va aparte de la descripción
                if (mot.territorio) p1 += `, ${mot.territorio}`;
            } else if (condEl.value === 'bcri') {
                p1 += `, con movimiento septal paradójico en relación a BCRI`;
            } else if (!hasPacemaker && !hasCRM) {
                p1 += `, con ${mot.descripcionMinuscula || 'motilidad parietal global y segmentaria conservada'}`;
            }
        }

        // Asincronía septal atribuible a estimulación por marcapasos o a post-operatorio de CRM
        if (hasPacemaker || hasCRM) {
            const asincCausa = hasPacemaker && hasCRM
                ? 'a la estimulación por marcapasos y al post-operatorio de cirugía de revascularización miocárdica'
                : hasPacemaker
                    ? 'a la estimulación por marcapasos'
                    : 'al post-operatorio de cirugía de revascularización miocárdica';
            p1 += `, observándose movimiento asincrónico del septum interventricular secundario ${asincCausa}`;
        }

        if (fevi) {
            const normalLimit = sexo === 'M' ? 52 : 54;
            // Coma antes de la conjunción: la cláusula de motilidad que la precede ya
            // trae sus propias "y", y sin la pausa la frase se vuelve ilegible.
            if      (fevi >= normalLimit) p1 += `, y función sistólica global preservada (FEy ${fevi}%)`;
            else if (fevi >= 41)          p1 += `. La función sistólica global se encuentra levemente deprimida (FEy ${fevi}%)`;
            else if (fevi >= 30)          p1 += `. La función sistólica global se encuentra moderadamente deprimida (FEy ${fevi}%)`;
            else                          p1 += `. La función sistólica global se encuentra severamente deprimida (FEy ${fevi}%)`;
        }
        paragraphs.push(p1 + '.');

        // ── P2: Diastolic function + LA + CO ──
        if (this.state.diastolicResult) {
            const dr   = this.state.diastolicResult;
            const isFA = ritmo === 'fa' || ritmo === 'flutter';
            const valsalvaPos = document.getElementById('ctx_valsalva')?.checked;
            const ctxNotes = [];
            if (mac)         ctxNotes.push(`la presencia de MAC limita la validez del E/e'`);
            if (bcri)        ctxNotes.push(`el BCRI excluye el e' septal`);
            if (valsalvaPos) ctxNotes.push(`Valsalva positivo`);

            // ── Diastolic display variables (ASE 2025 — two-part structure) ──
            const _eSep   = parseFloat(document.getElementById('onda_e_prime_septal')?.value) || 0;
            const _eLat   = parseFloat(document.getElementById('onda_e_prime_lateral')?.value) || 0;
            const _eeR    = parseFloat(document.getElementById('ee_ratio_display')?.value) || 0;
            const _lars   = parseFloat(document.getElementById('diast_lars')?.value) || 0;
            const _trivD  = parseFloat(document.getElementById('triv')?.value) || 0;
            const _eVal   = parseFloat(document.getElementById('onda_e')?.value) || 0;
            const _aVal   = parseFloat(document.getElementById('onda_a')?.value) || 0;
            // e' display: prefer average when both measured (ASE 2025 — onda_e_prime already computes prom)
            const _eProm  = (_eSep > 0 && _eLat > 0) ? parseFloat(((_eSep + _eLat) / 2).toFixed(1)) : 0;
            const _eDisp  = _eProm > 0 ? _eProm : (_eSep > 0 ? _eSep : _eLat);
            const _eLbl   = _eProm > 0 ? 'prom' : (_eSep > 0 ? 'sep' : 'lat');
            // E/A ratio — only shown for grades where it's diagnostically relevant (I, III)
            const _ea     = (!isFA && _eVal > 0 && _aVal > 0) ? parseFloat((_eVal / _aVal).toFixed(2)) : 0;
            // Clause 1 — Relaxation: e' alone (Normal, II) or E/A + e' (I, III, Indeterminate)
            const _rPartsBase = [...(_eDisp > 0 ? [`e' ${_eLbl} ${_eDisp} cm/s`] : [])];
            const _rPartsEA   = [...(_ea > 0 ? [`E/A ${_ea}`] : []), ..._rPartsBase];
            const _rStrBase   = _rPartsBase.length ? ` (${_rPartsBase.join(', ')})` : '';
            const _rStrEA     = _rPartsEA.length   ? ` (${_rPartsEA.join(', ')})`   : '';
            // Clause 2 — Filling pressures: E/e', secondary params, IT velocity as diastolic marker
            const _pParts = [
                ...(!mac && _eeR > 0 ? [`E/e' ${_eLbl} ${_eeR}`] : []),
                ...(_lars > 0  ? [`LARS ${_lars}%`]    : []),
                ...(_trivD > 0 ? [`TRIV ${_trivD} ms`]  : []),
                ...(velIt > 0  ? [`IT ${velIt} m/s`]   : []),
            ];
            const _pStr   = _pParts.length ? ` (${_pParts.join(', ')})` : '';
            // Combined for indeterminate (exclude IT to avoid duplication with P4)
            const _indParts = [..._rPartsEA, ..._pParts.filter(p => !p.startsWith('IT '))];
            const _indStr   = _indParts.length ? ` (${_indParts.join(', ')})` : '';

            let p2 = `Desde el punto de vista hemodinámico`;
            if (ctxNotes.length) p2 += ` (considerando que ${ctxNotes.join(' y ')})`;
            p2 += `, `;

            if (isFA) {
                if      (dr.grade === 'Normal' || dr.grade === 'I') p2 += `las presiones de llenado del VI se encuentran dentro de límites fisiológicos`;
                else if (dr.grade === 'II')            p2 += `se constatan presiones de llenado del VI elevadas`;
                else if (dr.grade === 'III')           p2 += `se constatan presiones de llenado del VI marcadamente elevadas`;
                else if (dr.grade === 'Indeterminado') p2 += `la evaluación de presiones de llenado resulta indeterminada`;
                else                                   p2 += dr.description.toLowerCase().replace(/^fa.*?[:\.]\s*/i, '').trim();
            } else {
                if (dr.grade === 'Normal')
                    p2 += `la función diastólica es normal, con relajación miocárdica conservada${_rStrBase} y presiones de llenado del VI dentro de límites fisiológicos${_pStr}`;
                else if (dr.grade === 'I')
                    p2 += `se identifica disfunción diastólica grado I, con relajación miocárdica prolongada${_rStrEA} y presiones de llenado del VI dentro de límites fisiológicos${_pStr}`;
                else if (dr.grade === 'II')
                    p2 += `se identifica disfunción diastólica grado II, con relajación miocárdica alterada${_rStrBase} y presiones de llenado del VI elevadas${_pStr}`;
                else if (dr.grade === 'III')
                    p2 += `se identifica disfunción diastólica grado III, con patrón de llenado restrictivo${_rStrEA} y presiones de llenado del VI marcadamente elevadas${_pStr}`;
                else if (dr.grade === 'Indeterminado' && this._diastolicaSinDatos())
                    // Faltan mediciones: no es lo mismo que criterios que discrepan
                    p2 += `la función diastólica no resulta valorable por datos insuficientes${_indStr}`;
                else if (dr.grade === 'Indeterminado')
                    p2 += `la evaluación diastólica resulta indeterminada por criterios contrapuestos${_indStr}`;
                else
                    p2 += dr.description.toLowerCase().replace(/^fa.*?[:\.]\s*/i, '').trim();
            }

            if      (volAi > 48)  p2 += `, asociado a dilatación severa de la aurícula izquierda (LAVI ${volAi} ml/m²)`;
            else if (volAi >= 42) p2 += `, asociado a dilatación moderada de la aurícula izquierda (LAVI ${volAi} ml/m²)`;
            else if (volAi >= 34) p2 += `, asociado a dilatación leve de la aurícula izquierda (LAVI ${volAi} ml/m²)`;
            else if (volAi > 0)   p2 += `; la aurícula izquierda presenta volumen indexado conservado (LAVI ${volAi} ml/m²)`;

            if (this.state.cardiacOutput) {
                const { sv, co, ci } = this.state.cardiacOutput;
                let gcLabel = '';
                if (ci) {
                    if      (ci < 2.2) gcLabel = 'bajo gasto cardíaco severo';
                    else if (ci < 2.5) gcLabel = 'bajo gasto cardíaco';
                    else if (ci > 4.0) gcLabel = 'estado hiperdinámico';
                } else if (co) {
                    if      (co < 4.0) gcLabel = 'bajo gasto cardíaco';
                    else if (co > 8.0) gcLabel = 'estado hiperdinámico';
                }
                if (gcLabel) {
                    const nums = ci ? `VS ${sv} ml, IC ${ci} L/min/m²` : `VS ${sv} ml, GC ${co} L/min`;
                    p2 += `. Se constata ${gcLabel} (${nums})`;
                    // The Doppler-derived SV depends on the LVOT diameter squared and can
                    // underestimate output in a severely dilated LV. Flag this so the number
                    // is read with clinical context rather than as a hard measurement.
                    if (isDilated && ci && ci < 2.2) {
                        p2 += `, estimado por ecocardiografía y a correlacionar con la clínica dado que el cálculo del volumen sistólico puede subestimarse en ventrículo izquierdo severamente dilatado`;
                    }
                }
            }

            paragraphs.push(p2 + '.');
        }

        // ── P3: Valves — per-valve descriptive sentences using morphology ──
        const morfAortica = document.getElementById('morf_aortica')?.value || '';
        const eaAva = document.getElementById('ea_ava')?.value;
        const eaGm  = document.getElementById('ea_grad_medio')?.value;
        const eaAvaIdx = document.getElementById('ea_ava_index')?.value;
        const eaCoef   = document.getElementById('ea_coef')?.value;
        const rankMap = { 'severa': 4, 'moderada': 3, 'leve': 2, 'minima': 1, 'esclerosis': 0.5, 'no': 0 };

        // Detalle cuantitativo de la insuficiencia aórtica (módulo avanzado iao_*):
        // alcance del jet, parámetros y flujo reverso holodiastólico en aorta descendente.
        const iaoDetalleStr = (() => {
            const iv = id => document.getElementById(id)?.value;
            const iN = id => parseFloat(iv(id)) || 0;
            const alcanceMap = {
                tsvi:   'el tracto de salida del ventrículo izquierdo (subvalvular)',
                mitral: 'el borde libre de la valva mitral anterior',
                apex:   'el tercio medio/apical del ventrículo izquierdo',
            };
            const alcance = iv('iao_jet_alcance');
            const iaoParams = [
                iN('iao_vc')        && `vena contracta ${iN('iao_vc')} cm`,
                iN('iao_pht')       && `PHT ${iN('iao_pht')} ms`,
                iN('iao_rvol')      && `volumen regurgitante ${iN('iao_rvol')} ml/latido`,
                iN('iao_eroa')      && `EROA ${iN('iao_eroa')} cm²`,
                iN('iao_jet_width') && `ancho del jet respecto del TSVI ${iN('iao_jet_width')}%`,
            ].filter(Boolean);
            const reverso = document.getElementById('iao_flujo_reverso')?.checked;

            // Sin datos cargados en el módulo avanzado no hay nada que agregar al grado
            if (!iaoParams.length && !reverso && (!alcance || alcance === 'tsvi')) return '';

            let d = '';
            if (alcance && alcanceMap[alcance]) d += `, con jet que alcanza ${alcanceMap[alcance]}`;
            if (iaoParams.length) d += `${d ? '' : ','} (${iaoParams.join(', ')})`;
            if (reverso) d += `, y flujo reverso holodiastólico en la aorta descendente supradiafragmática`;
            return d;
        })();

        const p3Sentences = [];
        const morfML = morfMitral.toLowerCase();
        const morfAL = morfAortica.toLowerCase();

        const morfHasEngros  = morfML.includes('engrosamiento');
        const morfHasTenting = morfML.includes('tenting');
        const morfHasMAC     = morfML.includes('mac') || morfML.includes('calcificación') || mac;
        const morfHasBicuspidia = morfAL.includes('bicuspidia');
        const rankIM = rankMap[imGrado] || 0;

        // Prótesis aórtica presente → no describir la válvula aórtica nativa como enferma
        const protChecked      = document.getElementById('prot_check')?.checked;
        const protPosVal       = document.getElementById('prot_posicion')?.value || '';
        const aorticProsthesis = protChecked && protPosVal === 'aortica';
        // Alcance del jet de IM (im_area_jet) — se anexa donde se describe la insuficiencia mitral
        const imJetMap = {
            leve:     ', con alcance del jet hasta el tercio proximal de la aurícula izquierda',
            moderada: ', con alcance del jet hasta los dos tercios de la aurícula izquierda',
            severa:   ', con alcance del jet hasta la pared posterior de la aurícula izquierda',
        };
        const imJetStr = imJetMap[document.getElementById('im_area_jet')?.value] || '';
        // Inversión sistólica del flujo en venas pulmonares — criterio de severidad de la IM
        const imVenasStr = document.getElementById('im_inversion_venas')?.checked
            ? `, con inversión del flujo sistólico en las venas pulmonares`
            : '';
        // Dirección y número de jets — se anexan a la oración de cada insuficiencia,
        // y sus advertencias metodológicas cierran el párrafo valvular.
        const jetIM  = this._jetCaracteristicas('im');
        const jetIAo = this._jetCaracteristicas('iao');
        // Dirección del jet antes del alcance, que es como se lee en el informe.
        // Si ya se nombró el jet al dar su dirección, el alcance se encadena con "que
        // alcanza" en lugar de repetir "con jet que alcanza".
        const imJetFullStr  = jetIM.descripcion + imJetStr;
        const iaoDetalleFullStr = jetIAo.descripcion +
            (jetIAo.descripcion ? iaoDetalleStr.replace(/^,\s*con jet que alcanza/, ' que alcanza') : iaoDetalleStr);

        // Texto del select (con tildes) para mostrar grados al usuario, en minúscula
        const gradeText = (id) => {
            const el = document.getElementById(id);
            return el ? (el.options[el.selectedIndex]?.text || '').toLowerCase() : '';
        };
        const imText = gradeText('im_grado');
        const iaText = gradeText('ia_grado');
        const eaText = gradeText('ea_grado');
        const emText = gradeText('em_grado');

        // Alteración estructural por válvula → habilita informar la insuficiencia "mínima".
        // Si la válvula es morfológicamente normal, la mínima es fisiológica y se omite.
        const aorticStructural = eaGrado !== 'no' || morfHasBicuspidia ||
                                 morfAL.includes('esclerosis') || morfAL.includes('engrosamiento') || morfAL.includes('calcific');
        const mitralStructural = morfHasEngros || morfHasMAC || emGrado !== 'no' ||
                                 morfML.includes('prolapso') || morfML.includes('flail') ||
                                 morfML.includes('reumá')   || morfML.includes('mixomatos') ||
                                 morfML.includes('esclerosis') || morfML.includes('fibroso');
        const reportIa = iaGrado !== 'no' && !(iaGrado === 'minima' && !aorticStructural);
        const reportIm = imGrado !== 'no' && !(imGrado === 'minima' && !mitralStructural);

        // ── Esclerosis bivalvular — integrated sentence ──
        const isBivalvularSclerosis = eaGrado === 'esclerosis' && !aorticProsthesis && (morfHasEngros || morfML.includes('fibroso'));
        if (isBivalvularSclerosis) {
            const eaVmax = parseFloat(document.getElementById('ea_vmax')?.value) || null;
            const vmaxStr = eaVmax ? ` (Vmax Ao ${eaVmax} m/s)` : '';
            let s = `Se observan cambios fibrocalcificados incipientes (esclerosis) en los aparatos valvulares mitral y aórtico, que condicionan un engrosamiento de las valvas sin restricción de su apertura sistólica${vmaxStr}`;
            if (imGrado !== 'no' && rankIM < 3) {
                const imVcB  = document.getElementById('im_vc')?.value;
                const imOreB = document.getElementById('im_ore')?.value;
                const imVrB  = document.getElementById('im_vr')?.value;
                const imPB   = [imVcB && `VC ${imVcB} mm`, imOreB && `EROA ${imOreB} cm²`, imVrB && `VR ${imVrB} ml`].filter(Boolean);
                const imPsB  = imPB.length ? ` (${imPB.join(', ')})` : '';
                s += `. Se asocia insuficiencia mitral ${imText}${imPsB}${imJetFullStr}${imVenasStr} sin repercusión hemodinámica, mientras que la válvula aórtica no presenta flujos patológicos significativos`;
            } else if (imGrado !== 'no' && rankIM >= 3) {
                s += `. Se constata insuficiencia mitral ${imText}${imJetFullStr}${imVenasStr}`;
            } else {
                if (iaGrado !== 'no') {
                    s += `. La válvula aórtica no presenta estenosis significativa; se registra insuficiencia aórtica ${iaText}${iaoDetalleFullStr}`;
                } else {
                    s += `, sin flujos patológicos significativos`;
                }
            }
            p3Sentences.push(s);
            // Advertencias del jet, pegadas a la oración que describen
            if (reportIm && jetIM.advertencia)  p3Sentences.push(jetIM.advertencia.replace(/\.$/, ''));
            if (reportIa && jetIAo.advertencia) p3Sentences.push(jetIAo.advertencia.replace(/\.$/, ''));
        } else {
            // ── Mitral ──
            const hasMitralFinding = reportIm || emGrado !== 'no' || morfHasMAC || morfHasEngros || morfHasTenting;
            if (hasMitralFinding) {
                // La morfología cargada se enuncia como oración propia cuando describe una
                // alteración estructural y la oración del hallazgo no la reproduce por sí sola.
                const morfMitralGenerico = !morfMitral.trim() || /valvas finas y móviles/i.test(morfML);
                const morfMitralEnHallazgo = (reportIm && rankIM < 3 && morfHasEngros) ||
                                             (!reportIm && emGrado === 'no' && (morfHasEngros || morfHasTenting));
                let morfMitralEmitida = false;
                if (!morfMitralGenerico && !morfMitralEnHallazgo && (reportIm || emGrado !== 'no')) {
                    p3Sentences.push(`La válvula mitral presenta ${morfMitral.charAt(0).toLowerCase() + morfMitral.slice(1)}`);
                    morfMitralEmitida = true;
                }
                // Evita repetir la MAC si la morfología recién enunciada ya la describe
                const macYaDescripto = morfMitralEmitida && (morfML.includes('mac') || morfML.includes('calcific'));

                let s = '';
                if (emGrado !== 'no') {
                    s = `Se constata estenosis mitral ${emText}`;
                    const emAva = document.getElementById('em_area_pht')?.value;
                    const emGm  = document.getElementById('em_grad_medio')?.value;
                    const emParams = [emAva && `área ${emAva} cm²`, emGm && `gradiente medio ${emGm} mmHg`].filter(Boolean);
                    if (emParams.length) s += ` (${emParams.join(', ')})`;
                    if (morfHasMAC && !macYaDescripto) s += `, en contexto de calcificación del anillo mitral (MAC)`;
                } else if (reportIm) {
                    const imVc  = document.getElementById('im_vc')?.value;
                    const imOre = document.getElementById('im_ore')?.value;
                    const imVr  = document.getElementById('im_vr')?.value;
                    const imParams = [imVc && `VC ${imVc} mm`, imOre && `EROA ${imOre} cm²`, imVr && `VR ${imVr} ml`].filter(Boolean);
                    const imParamsStr = imParams.length ? ` (${imParams.join(', ')})` : '';
                    // Infer functional (secondary) MR when the valve is structurally normal
                    // but the LV is dilated with depressed systolic function: the leaflets
                    // tether (tenting) due to annular dilation / papillary displacement.
                    const morfStructural = morfHasEngros || morfML.includes('prolapso') ||
                                           morfML.includes('flail') || morfHasMAC ||
                                           morfML.includes('reumá') || morfML.includes('mixomatos');
                    const inferFunctional = !morfStructural && isDilated && fevi > 0 && fevi < 40;
                    if (rankIM >= 3) {
                        s = `Se constata insuficiencia mitral ${imText}${imParamsStr}`;
                        if (morfHasTenting || inferFunctional) s += ` de mecanismo funcional, secundaria a dilatación/remodelado del VI con tenting de las valvas`;
                    } else {
                        if (morfHasEngros)                        s = `Se evidencia engrosamiento de las valvas mitrales con insuficiencia valvular ${imText}${imParamsStr}`;
                        else if (morfHasTenting || inferFunctional) s = `Se constata insuficiencia mitral ${imText}${imParamsStr} de mecanismo funcional por tenting secundario a dilatación de cavidades`;
                        else                                      s = `Se registra insuficiencia mitral ${imText}${imParamsStr}`;
                    }
                    if (morfHasMAC && !macYaDescripto) s += `, con calcificación del anillo mitral (MAC)`;
                    s += imJetFullStr + imVenasStr;
                } else if (morfHasMAC) {
                    s = 'Se evidencia calcificación del anillo mitral (MAC)';
                } else if (morfHasEngros || morfHasTenting) {
                    const morfDesc = morfMitral || 'engrosamiento de las valvas mitrales';
                    s = `La válvula mitral presenta ${morfDesc.charAt(0).toLowerCase() + morfDesc.slice(1)}, sin insuficiencia ni estenosis significativas`;
                }
                if (s) p3Sentences.push(s);
            } else if (!(protChecked && protPosVal === 'mitral')) {
                // Válvula mitral sin hallazgos — se describe explícitamente, igual que la aórtica
                const morfMitralDesc = morfMitral.trim();
                p3Sentences.push(morfMitralDesc
                    ? `La válvula mitral presenta ${morfMitralDesc.charAt(0).toLowerCase() + morfMitralDesc.slice(1)}, sin estenosis ni insuficiencia significativas`
                    : `La válvula mitral es morfológicamente normal, sin valvulopatías significativas`);
            }
            if (reportIm && jetIM.advertencia) p3Sentences.push(jetIM.advertencia.replace(/\.$/, ''));

            // ── Aortic ── (se omite si hay prótesis aórtica: la válvula nativa fue reemplazada)
            if (!aorticProsthesis) {
                const eaVmaxVal = document.getElementById('ea_vmax')?.value;
                const eaVmaxStr = eaVmaxVal ? ` (Vmax Ao ${eaVmaxVal} m/s)` : '';
                const hasAorticFinding = eaGrado !== 'no' || reportIa;
                if (hasAorticFinding) {
                    // Morfología aórtica cargada — se enuncia aparte salvo que la propia
                    // oración del hallazgo ya la describa (esclerosis, bicuspidia).
                    const morfAoGenerico = !morfAortica.trim() || /trivalva|sigmoideas finas y móviles/i.test(morfAL);
                    const morfAoEnHallazgo = eaGrado === 'esclerosis' ||
                                             (eaGrado === 'no' && reportIa && morfHasBicuspidia);
                    if (!morfAoGenerico && !morfAoEnHallazgo) {
                        const morfAoDesc = morfAortica.replace(/^válvula\s+/i, '');
                        p3Sentences.push(`La válvula aórtica presenta ${morfAoDesc.charAt(0).toLowerCase() + morfAoDesc.slice(1)}`);
                    }

                    let s = '';
                    if (eaGrado === 'esclerosis') {
                        s = `La válvula aórtica presenta esclerosis (engrosamiento focal) sin obstrucción${eaVmaxStr}`;
                        if (reportIa) s += ` con insuficiencia aórtica ${iaText}${iaoDetalleFullStr}`;
                        else s += `, sin insuficiencia significativa`;
                    } else if (eaGrado !== 'no') {
                        s = `Se constata estenosis aórtica ${eaText}`;
                        const eaParams = [
                            eaVmaxVal && `Vmax ${eaVmaxVal} m/s`,
                            eaGm      && `gradiente medio ${eaGm} mmHg`,
                            eaAva     && `AVA ${eaAva} cm²`,
                            eaAvaIdx  && `AVA indexada ${eaAvaIdx} cm²/m²`,
                            eaCoef    && `coeficiente adimensional ${eaCoef}`,
                        ].filter(Boolean);
                        if (eaParams.length) s += ` (${eaParams.join(', ')})`;
                        if (reportIa) s += `, asociada a insuficiencia aórtica ${iaText}${iaoDetalleFullStr}`;
                    } else if (reportIa) {
                        s = `Se registra insuficiencia aórtica ${iaText}`;
                        if (morfHasBicuspidia) s += ` en contexto de sospecha de válvula bicúspide`;
                        s += iaoDetalleFullStr;
                    }
                    if (s) p3Sentences.push(s);
                    if (reportIa && jetIAo.advertencia) p3Sentences.push(jetIAo.advertencia.replace(/\.$/, ''));
                } else {
                    // Aortic valve normal — always describe explicitly
                    let s;
                    if (morfAortica) {
                        const morfDesc = morfAortica.replace(/^válvula\s+/i, '');
                        const morfDescL = morfDesc.charAt(0).toLowerCase() + morfDesc.slice(1);
                        if (morfDesc.toLowerCase().includes('esclerosis')) {
                            s = `La válvula aórtica presenta ${morfDescL}${eaVmaxStr}, sin estenosis o insuficiencia significativas`;
                        } else {
                            s = `La válvula aórtica es ${morfDescL}, sin estenosis o insuficiencia significativas`;
                        }
                    } else {
                        s = `La válvula aórtica es morfológicamente normal, sin valvulopatías significativas`;
                    }
                    p3Sentences.push(s);
                }
            }
        }

        // ASIA / FOP
        const asiaChecked = document.getElementById('asia_check')?.checked;
        if (asiaChecked) {
            const asiaExc = parseFloat(document.getElementById('asia_excursion')?.value) || 0;
            const asiaShuntVal = document.getElementById('asia_shunt')?.value || 'no';
            if (asiaExc > 0) {
                const asiaType = asiaExc >= 10 ? 'aneurisma del septum interauricular (ASIA)' : 'septum interauricular hipermóvil';
                let asiaS = `Se evidencia ${asiaType}, con excursión máxima de ${asiaExc} mm`;
                asiaS += asiaShuntVal !== 'no' ? ', con paso de flujo a través del mismo (FOP)' : ', sin shunt evidente por Doppler Color';
                p3Sentences.push(asiaS);
            }
        }

        let p3 = p3Sentences.length > 0
            ? p3Sentences.join('. ')
            : (aorticProsthesis
                ? 'La válvula mitral es morfológicamente normal'
                : 'El aparato valvular mitral y aórtico es morfológicamente normal, sin valvulopatías significativas');

        // Válvula pulmonar — texto fijo (la app no captura patología pulmonar).
        // Para quitarlo, poné INCLUIR_VALVULA_PULMONAR en false.
        const INCLUIR_VALVULA_PULMONAR = false;
        if (INCLUIR_VALVULA_PULMONAR) p3 += '. La válvula pulmonar es de morfología y apertura conservadas';

        // Aorta — reportar valores indexados siempre que estén cargados (normal vs dilatada)
        const aoRaiz = parseFloat(document.getElementById('ao_raiz')?.value) || 0;
        const aoAsc  = parseFloat(document.getElementById('ao_asc')?.value) || 0;
        if (sc && (aoRaiz || aoAsc)) {
            const rootLimit  = sexo === 'M' ? 2.15 : 2.11;
            const ascLimit   = sexo === 'M' ? 2.11 : 2.03;
            const aoRaizIdx  = aoRaiz ? aoRaiz / sc / 10 : 0;
            const aoAscIdx   = aoAsc  ? aoAsc  / sc / 10 : 0;
            const rootDil    = aoRaizIdx > rootLimit;
            const ascDil     = aoAscIdx  > ascLimit;
            const normSegs = [];
            if (aoRaiz && !rootDil) normSegs.push(`raíz ${aoRaiz} mm [${aoRaizIdx.toFixed(2)} cm/m²]`);
            if (aoAsc  && !ascDil)  normSegs.push(`ascendente ${aoAsc} mm [${aoAscIdx.toFixed(2)} cm/m²]`);
            if (normSegs.length) p3 += `. La aorta torácica proximal presenta dimensiones conservadas (${normSegs.join(', ')})`;
            if (rootDil) p3 += `. La raíz aórtica se encuentra dilatada (${aoRaiz} mm, ${aoRaizIdx.toFixed(2)} cm/m²)`;
            if (ascDil)  p3 += `. La aorta ascendente se encuentra dilatada (${aoAsc} mm, ${aoAscIdx.toFixed(2)} cm/m²)`;
        }

        // Prótesis valvular — descripción completa de los parámetros cargados
        const hasProtesis = document.getElementById('prot_check')?.checked;
        if (hasProtesis) {
            const pPosEl   = document.getElementById('prot_posicion');
            const pTipoEl  = document.getElementById('prot_tipo');
            const pPosText = pPosEl  ? pPosEl.options[pPosEl.selectedIndex]?.text?.toLowerCase()   : 'valvular';
            const pTipoTxt = pTipoEl ? pTipoEl.options[pTipoEl.selectedIndex]?.text?.toLowerCase() : '';
            const pNum     = document.getElementById('prot_numero')?.value?.trim();
            const pVmax    = document.getElementById('prot_vmax')?.value;
            const pGm      = document.getElementById('prot_gm')?.value;
            const pDviRaw  = document.getElementById('prot_dvi_disp')?.textContent?.trim();
            const pIeoaRaw = document.getElementById('prot_ieoa_disp')?.textContent?.trim();
            const pDvi     = (pDviRaw  && pDviRaw  !== '-') ? pDviRaw  : '';
            const pIeoa    = (pIeoaRaw && pIeoaRaw !== '-') ? pIeoaRaw : '';
            const pInsuf   = document.getElementById('prot_insuficiencia')?.value || 'no';

            let protStr = `Portador de reemplazo valvular en posición ${pPosText} con prótesis ${pTipoTxt}`;
            if (pNum) protStr += ` (Modelo/Nº ${pNum})`;
            const protParams = [];
            if (pVmax) protParams.push(`velocidad pico ${pVmax} m/s`);
            if (pGm)   protParams.push(`gradiente medio ${pGm} mmHg`);
            if (pDvi)  protParams.push(`DVI ${pDvi}`);
            if (pIeoa) protParams.push(`iEOA ${pIeoa} cm²/m²`);
            const ext = this._protesisMedicionesExtra();
            if (ext.eoa)  protParams.push(`EOA ${ext.eoa} cm²`);
            if (ext.at)   protParams.push(`tiempo de aceleración ${ext.at} ms`);
            if (ext.atEt) protParams.push(`AT/ET ${ext.atEt}`);
            if (ext.pht)  protParams.push(`PHT ${ext.pht} ms`);
            if (protParams.length) protStr += `. Parámetros: ${protParams.join(', ')}`;

            // Regurgitación (peri)protésica — combina tipo (prot_insuficiencia) con grado (iaGrado) si es aórtica
            const sigIa = iaGrado !== 'no' && iaGrado !== 'minima';
            if (aorticProsthesis) {
                if      (pInsuf === 'paravalvular')   protStr += `, con insuficiencia paravalvular (leak)${sigIa ? ' ' + iaText : ''}`;
                else if (pInsuf === 'intraprotesica') protStr += `, con insuficiencia intraprotésica${sigIa ? ' ' + iaText : ''}`;
                else if (sigIa)                       protStr += `, con insuficiencia (peri)protésica ${iaText}`;
            } else {
                if      (pInsuf === 'paravalvular')   protStr += `, con insuficiencia paravalvular (leak)`;
                else if (pInsuf === 'intraprotesica') protStr += `, con insuficiencia intraprotésica`;
            }
            if (this.state.protAlert) protStr += `. ${this.state.protAlert}`;
            p3 += `. ${protStr}`;
        }
        paragraphs.push(p3 + '.');

        // ── P4: Right chambers + HTP (always) ──
        const itNoVal    = document.getElementById('it_grado')?.value === 'no_valorable';
        const htpResult  = (!itNoVal && this.state.psap > 0) ? this.calculateHTPProbability() : null;
        const sPrimaVdNum = parseFloat(document.getElementById('s_prima_vd')?.value) || 0;
        const vdDepressed = (tapse > 0 && tapse <= 17) || (sPrimaVdNum > 0 && sPrimaVdNum < 10);
        const adDilated   = adArea > 18 || adEstado === 'dilatada';
        const vdDilated   = vdBasal > 41 || vdEstado === 'dilatado';
        // Medidas cargadas de cavidades derechas — se vuelcan junto al hallazgo cualitativo
        const adAreaIdx  = parseFloat(document.getElementById('ad_area_index')?.value) || 0;
        const vdMedio    = parseFloat(document.getElementById('vd_medio')?.value) || 0;
        const vdLongitud = parseFloat(document.getElementById('vd_longitud')?.value) || 0;
        const adMedidas  = adArea
            ? [`área ${adArea} cm²`, adAreaIdx && `indexada ${adAreaIdx} cm²/m²`].filter(Boolean)
            : [];
        const vdMedidas = [
            vdBasal    && `basal ${vdBasal} mm`,
            vdMedio    && `medio ${vdMedio} mm`,
            vdLongitud && `longitud ${vdLongitud} mm`,
        ].filter(Boolean);
        const adMedidasStr = adMedidas.length ? ` (${adMedidas.join(', ')})` : '';
        const vdMedidasStr = vdMedidas.length ? ` (${vdMedidas.join(', ')})` : '';

        const rightFindings = [];
        if (adDilated)   rightFindings.push(`dilatación auricular derecha${adMedidasStr}`);
        if (vdDilated)   rightFindings.push(`ventrículo derecho dilatado${vdMedidasStr}`);
        if (vdDepressed) rightFindings.push(`disfunción sistólica del VD (TAPSE ${tapse} mm${sPrimaVdNum ? `, S' ${sPrimaVdNum} cm/s` : ''})`);

        let p4 = '';
        if (rightFindings.length > 0) {
            p4 = `Las cavidades derechas evidencian ${rightFindings.join(', ')}`;
            // Medidas de la cavidad no dilatada — para que ninguna quede sin reportar
            const normales = [
                !adDilated && adMedidas.length && `aurícula derecha de dimensiones normales${adMedidasStr}`,
                !vdDilated && vdMedidas.length && `ventrículo derecho de dimensiones normales${vdMedidasStr}`,
            ].filter(Boolean);
            if (normales.length) p4 += `, con ${normales.join(' y ')}`;
            if (!vdDepressed && tapse > 0) {
                p4 += `, conservando la función sistólica del VD (TAPSE ${tapse} mm${sPrimaVdNum ? `, S' ${sPrimaVdNum} cm/s` : ''})`;
            }
        } else {
            p4 = `Las cavidades derechas son de dimensiones y función conservadas`;
            const p4Medidas = [
                adMedidas.length && `aurícula derecha ${adMedidas.join(', ')}`,
                vdMedidas.length && `ventrículo derecho ${vdMedidas.join(', ')}`,
                tapse > 0 && `TAPSE ${tapse} mm`,
                sPrimaVdNum && `S' ${sPrimaVdNum} cm/s`,
            ].filter(Boolean);
            if (p4Medidas.length) p4 += ` (${p4Medidas.join('; ')})`;
        }

        if (hasPacemaker) p4 += `. Se visualiza catéter de marcapasos en cavidades derechas`;

        // Indirect HTP signs
        const htpSeptum   = document.getElementById('htp_septum')?.checked;
        const htpPulmonar = document.getElementById('htp_pulmonar')?.checked;
        const paatNum     = parseFloat(document.getElementById('paat')?.value) || 0;
        const htpIndir    = [];
        if (htpSeptum)                      htpIndir.push('movimiento septal paradójico');
        if (htpPulmonar)                    htpIndir.push('dilatación del tronco pulmonar');
        if (paatNum > 0 && paatNum < 100)   htpIndir.push(`tiempo de aceleración pulmonar corto (${paatNum} ms)`);
        if (htpIndir.length > 0) {
            p4 += `. Se observan signos indirectos de sobrecarga de presiones pulmonares: ${htpIndir.join(', ')}`;
        }

        // IT grade + quantification for significant grades
        const itGradoVal   = document.getElementById('it_grado')?.value;
        const sigIT        = ['moderada', 'severa', 'masiva', 'torrencial'].includes(itGradoVal);
        const itVcQ        = document.getElementById('it_vc')?.value;
        const itOreQ       = document.getElementById('it_ore')?.value;
        const itVrQ        = document.getElementById('it_vr')?.value;
        const itFlujHepQ   = document.getElementById('it_flujo_hep')?.value;
        const itQuantParts = [];
        if (itVcQ)  itQuantParts.push(`VC ${itVcQ} mm`);
        if (itOreQ) itQuantParts.push(`ORE ${itOreQ} cm²`);
        if (itVrQ)  itQuantParts.push(`VR ${itVrQ} ml`);
        const itQuantStr = itQuantParts.length ? ` (${itQuantParts.join(', ')})` : '';
        let itFlujStr = '';
        if      (itFlujHepQ === 'reverso')         itFlujStr = '; reverso sistólico en venas suprahepáticas';
        else if (itFlujHepQ === 'normal' && sigIT) itFlujStr = '; flujo sistólico anterógrado conservado en venas suprahepáticas';
        // Dirección/número del jet tricuspídeo: se antepone al flujo hepático
        const jetIT = this._jetCaracteristicas('it');
        itFlujStr = jetIT.descripcion + itFlujStr;

        if (itNoVal) {
            p4 += `. No se observa flujo de insuficiencia tricuspídea que permita estimar la presión sistólica de la arteria pulmonar`;
        } else if (htpResult) {
            const velStr = velIt ? ` (Vmax IT ${velIt} m/s${itQuantParts.length ? ', ' + itQuantParts.join(', ') : ''})` : itQuantStr;
            // El grado es el cargado, no un "leve" fijo: la probabilidad de HTP baja
            // no implica que la insuficiencia tricuspídea sea leve. Y va en las dos
            // ramas: omitirlo cuando la probabilidad era intermedia o alta dejaba una
            // IT torrencial escrita igual que una leve en cuanto había una Vmax cargada.
            const itGradoTxt = (itGradoVal && itGradoVal !== 'no') ? ` ${itGradoVal}` : '';
            if (htpResult.probability === 'Baja') {
                p4 += `. Se constata insuficiencia tricuspídea${itGradoTxt}${velStr}${itFlujStr}, con baja probabilidad de hipertensión pulmonar (PSAP estimada en ${this.state.psap} mmHg)`;
            } else {
                // Misma forma que la rama de arriba a propósito: con "determina" como
                // verbo, el inciso de las venas suprahepáticas quedaba entre el sujeto
                // y el verbo y partía la oración ("...suprahepáticas determina una...").
                p4 += `. Se constata insuficiencia tricuspídea${itGradoTxt}${velStr}${itFlujStr}, con probabilidad ecocardiográfica de hipertensión pulmonar ${htpResult.probability.toLowerCase()} (PSAP estimada de ${this.state.psap} mmHg)`;
                // If filling pressures are elevated (grade II/III diastolic dysfunction),
                // the PH most likely has a post-capillary (left heart) component.
                const _dr = this.state.diastolicResult;
                if (_dr && (_dr.grade === 'II' || _dr.grade === 'III') && htpResult.probability !== 'Baja') {
                    p4 += `, compatible con componente postcapilar en el contexto de las presiones de llenado elevadas`;
                }
            }
        } else {
            if (itGradoVal && itGradoVal !== 'no' && velIt > 0) {
                p4 += `. Se registra insuficiencia tricuspídea ${itGradoVal}${itQuantStr}${itFlujStr} (Vmax IT ${velIt} m/s), sin hipertensión pulmonar significativa estimable`;
            } else if (itGradoVal && itGradoVal !== 'no') {
                // Grado cargado sin velocidad regurgitante: se informa la insuficiencia,
                // sin estimar presión pulmonar. Antes sólo aparecía si había cuantificación,
                // y una IT graduada a ojo desaparecía del informe.
                p4 += `. Se constata insuficiencia tricuspídea ${itGradoVal}${itQuantStr}${itFlujStr}`;
            }
        }
        if (!itNoVal && itGradoVal !== 'no' && jetIT.advertencia) {
            p4 += `. ${jetIT.advertencia.replace(/\.$/, '')}`;
        }
        paragraphs.push(p4 + '.');

        // ── P5: Pericardium (always close) ──
        if (pePresente) {
            const peSize  = parseFloat(document.getElementById('pe_tamano')?.value) || 0;
            const peGrade = peSize >= 20 ? 'severo' : peSize >= 10 ? 'moderado' : 'leve';
            const peLocEl = document.getElementById('pe_ubicacion');
            const peLoc   = peLocEl ? peLocEl.options[peLocEl.selectedIndex]?.text?.toLowerCase() : '';
            const alarmMap = {
                pe_colapso_ad:      'colapso sistólico de la aurícula derecha',
                pe_colapso_vd:      'colapso diastólico del ventrículo derecho',
                pe_variacion_flujo: 'variación respiratoria del flujo mitral mayor al 25%',
                pe_vci_dilatada:    'vena cava inferior dilatada sin colapso inspiratorio (plétora)',
            };
            const alarms = Object.keys(alarmMap).filter(id => document.getElementById(id)?.checked);
            let peStr = `Se constata derrame pericárdico ${peGrade}`;
            if (peLoc && peLoc !== 'no especificado' && peLoc !== '-') peStr += ` de distribución ${peLoc}`;
            if (peSize > 0) peStr += `, con separación máxima de ${peSize} mm`;
            peStr += alarms.length
                ? `, con signos ecocardiográficos de compromiso hemodinámico: ${alarms.map(id => alarmMap[id]).join(', ')}`
                : ', sin signos de compromiso hemodinámico';
            paragraphs.push(peStr + '.');
        } else {
            paragraphs.push('El pericardio se encuentra libre, sin derrame ni engrosamientos.');
        }

        return `IMPRESIÓN DIAGNÓSTICA:\n${paragraphs.join('\n\n')}`;
    }

    /**
     * Collect all relevant clinical data from DOM + state into a JSON object
     * Used by generateAIReport() to build the Gemini prompt payload
     */
    _buildClinicalDataJSON() {
        const v = id => document.getElementById(id)?.value || null;
        const n = id => parseFloat(document.getElementById(id)?.value) || null;
        const c = id => document.getElementById(id)?.checked || false;
        const sel = id => {
            const el = document.getElementById(id);
            return el ? el.options[el.selectedIndex]?.text : null;
        };

        const fevi = n('fevi');
        const sexo = v('sexo');
        const normalFEy = sexo === 'M' ? 52 : 54;
        const feviLabel = fevi
            ? fevi >= normalFEy ? 'conservada'
              : fevi >= 41 ? 'levemente deprimida'
              : fevi >= 30 ? 'moderadamente deprimida'
              : 'severamente deprimida'
            : null;

        const ddvi = n('ddvi');
        const dilatado = ddvi ? this.calc.isLVDilated(ddvi, sexo) : false;

        const dr = this.state.diastolicResult;
        const co = this.state.cardiacOutput;
        const psap = this.state.psap || null;

        const ctx = {
            bcri:     c('ctx_bcri'),
            mac:      c('ctx_mac'),
            im_severa: c('ctx_im'),
            mcp:      c('ctx_mcp'),
            valsalva: c('ctx_valsalva')
        };
        const activeCtx = Object.keys(ctx).filter(k => ctx[k]);

        const volAi = n('vol_ai');
        const aiLabel = volAi
            ? volAi > 48 ? 'severamente dilatada'
              : volAi >= 42 ? 'moderadamente dilatada'
              : volAi >= 34 ? 'levemente dilatada'
              : 'normal'
            : null;

        const tapse = n('tapse');
        const sPrima = n('s_prima_vd');
        const vdFuncion = tapse
            ? tapse < 17 ? 'deprimida'
              : tapse < 20 ? 'límite'
              : 'conservada'
            : null;

        // Motility text
        let motilityText = null;
        if (this.motility) {
            const motGlobal = v('motilidad_global');
            if (motGlobal !== 'conservada') {
                motilityText = this.motility.generateConclusion()?.replace(/\.$/, '') || null;
            }
        }

        const antecedentes = [
            document.getElementById('ant_hta')?.checked         && 'HTA',
            document.getElementById('ant_isquemia')?.checked    && 'Cardiopatía Isquémica',
            document.getElementById('ant_crm')?.checked         && 'Revascularización Miocárdica (CRM)',
            document.getElementById('ant_epoc')?.checked        && 'EPOC/Enfermedad Pulmonar',
            document.getElementById('ant_fa')?.checked          && 'Fibrilación Auricular Previa',
            document.getElementById('ant_marcapasos')?.checked  && 'Marcapasos/CDI',
            document.getElementById('ant_dm')?.checked          && 'Diabetes Mellitus',
            document.getElementById('ant_irc')?.checked         && 'Insuficiencia Renal Crónica',
            document.getElementById('ant_valvulopatia')?.checked && 'Valvulopatía Conocida',
            document.getElementById('ant_atc')?.checked         && 'Angioplastia Coronaria (ATC/Stent)',
            document.getElementById('ant_rva')?.checked         && 'Recambio Valvular Aórtico',
            document.getElementById('ant_rvm')?.checked         && 'Recambio Valvular Mitral',
        ].filter(Boolean);
        const antLibre = document.getElementById('ant_libre')?.value?.trim() || null;
        return {
            datos_fisicos: {
                sexo: sexo === 'F' ? 'Femenino' : 'Masculino',
                edad_anos: n('edad'),
                peso_kg: n('peso'), altura_cm: n('altura'),
                sc_m2: this.state.bsa ? parseFloat(this.state.bsa.toFixed(2)) : null,
                imc: this.state.bmi ? parseFloat(this.state.bmi.toFixed(1)) : null
            },
            antecedentes: antecedentes.length ? antecedentes : null,
            motivo_consulta: antLibre,
            ritmo: sel('ritmo'),
            conduccion: document.getElementById('conduccion')?.value !== 'normal' ? sel('conduccion') : 'Normal',
            vi: {
                siv_mm: n('siv'), pp_mm: n('pp'), ddvi_mm: ddvi,
                fevi_pct: fevi, fevi_clasificacion: feviLabel,
                masa_indexada_g_m2: this.state.lvMassIndex > 0 ? Math.round(this.state.lvMassIndex) : null,
                rwt: this.state.rwt ? parseFloat(this.state.rwt.toFixed(2)) : null,
                geometria: this.state.geometry || null,
                dilatado,
                motilidad: motilityText || (v('motilidad_global') === 'conservada' ? 'conservada' : null)
            },
            doppler_diastolico: {
                onda_e_cms: n('onda_e'), onda_a_cms: n('onda_a'),
                e_septal_cms: n('onda_e_prime_septal'), e_lateral_cms: n('onda_e_prime_lateral'),
                e_promedio_cms: n('onda_e_prime'),
                ee_ratio: n('ee_ratio_display'),
                lavi_ml_m2: volAi, triv_ms: n('triv'), td_ms: n('td'),
                valsalva_positivo: c('ctx_valsalva'),
                contexto_especial: activeCtx.length ? activeCtx : null
            },
            funcion_diastolica: dr ? { grado: dr.grade, descripcion: dr.description } : null,
            auricula_izquierda: { lavi_ml_m2: volAi, clasificacion: aiLabel },
            valvula_mitral: {
                morfologia: v('morf_mitral'),
                insuficiencia_grado: v('im_grado'),
                vc_mm: n('im_vc'), ore_cm2: n('im_ore'), vol_reg_ml: n('im_vr'),
                estenosis_grado: v('em_grado'),
                grad_medio_mmhg: n('em_grad_medio'), area_cm2: n('em_area_pht'),
                hallazgos_avanzados_im: window.mitralRegurgitation ? window.mitralRegurgitation.generateFindings() : null,
                hallazgos_avanzados_em: window.mitralStenosis ? window.mitralStenosis.generateFindings() : null
            },
            valvula_aortica: {
                morfologia: v('morf_aortica'),
                estenosis_grado: v('ea_grado'),
                vmax_ms: n('ea_vmax'), grad_medio_mmhg: n('ea_grad_medio'),
                ava_cm2: n('ea_ava'), ava_indexada: n('ea_ava_index'), coef_adimensional: n('ea_coef'),
                insuficiencia_grado: v('ia_grado'),
                hallazgos_avanzados_ia: window.aorticRegurgitationModule ? window.aorticRegurgitationModule.generateFindings() : null
            },
            aorta: (() => {
                const raiz = n('ao_raiz');
                const asc  = n('ao_asc');
                const bsa  = this.state.bsa || null;
                return {
                    raiz_mm: raiz,
                    ascendente_mm: asc,
                    raiz_cm_m2: (raiz && bsa) ? parseFloat((raiz / 10 / bsa).toFixed(2)) : null,
                    ascendente_cm_m2: (asc && bsa)  ? parseFloat((asc  / 10 / bsa).toFixed(2)) : null
                };
            })(),
            hemodinamica_tsvi: co ? {
                sv_ml: co.sv, gc_l_min: co.co, ic_l_min_m2: co.ci
            } : null,
            cavidades_derechas: {
                ad_area_cm2: n('ad_area'), vd_basal_mm: n('vd_basal'),
                tapse_mm: tapse, s_prima_cms: sPrima, funcion_vd: vdFuncion
            },
            valvula_tricuspide: (() => {
                const itGrado = v('it_grado');
                const itNoVal = itGrado === 'no_valorable';
                return {
                    insuficiencia_grado: itGrado,
                    vel_it_ms: itNoVal ? null : n('vel_it'),
                    psap_mmhg: itNoVal ? null : (psap || null),
                    psap_no_estimable: itNoVal || (!psap && !n('vel_it')),
                    vc_mm: n('it_vc'),
                    ore_cm2: n('it_ore'),
                    vol_reg_ml: n('it_vr'),
                    flujo_hepatico: v('it_flujo_hep'),
                    hallazgos_avanzados_it: window.tricuspidRegurgitationModule ? window.tricuspidRegurgitationModule.generateFindings() : null
                };
            })(),
            htp: psap ? {
                psap_mmhg: psap,
                probabilidad: this.calculateHTPProbability()?.probability || null
            } : null,
            pericardio: {
                libre: !c('pe_presente'),
                tamano_mm: c('pe_presente') ? n('pe_tamano') : null
            }
        };
    }

    /**
     * Generate narrative report using Gemini AI
     * Builds clinical JSON, calls Gemini, replaces CONCLUSIONES with AI response
     */
    async generateAIReport() {
        if (!window.GeminiAI) {
            this.showToast('Módulo Gemini no cargado. Recargá la página.');
            return;
        }
        if (!GeminiAI.isConfigured()) {
            this.showToast('Configurá tu Gemini API key en ⚙️ primero.');
            this.showSyncSetupModal();
            return;
        }

        const previousText = document.getElementById('resultado').value;
        if (this.reportEdited && previousText.trim() &&
            !confirm('El informe fue editado a mano. ¿Generar con IA y reemplazar esos cambios?')) return;

        const requestId = ++this._aiRequestId;
        const btn = document.getElementById('mode_ia');
        const originalText = btn?.textContent || 'Gemini IA';
        if (btn) { btn.disabled = true; btn.textContent = 'Generando...'; }

        try {
            this.calculateNow();
            const request = {
                study: this._getStudySnapshot(), studyRevision: this._studyRevision,
                text: document.getElementById('resultado').value, textRevision: this._reportTextRevision,
                mode: this.reportMode,
            };
            const stillCurrent = () => {
                this._trackStudyChanges();
                const valid = requestId === this._aiRequestId && request.study === this._getStudySnapshot() &&
                    request.studyRevision === this._studyRevision && request.textRevision === this._reportTextRevision &&
                    request.text === document.getElementById('resultado').value && request.mode === this.reportMode;
                if (!valid) this.showToast('El estudio o el informe cambió durante la generación. Se conservó el texto actual; volvé a generar con IA si lo necesitás.');
                return valid;
            };

            // Build compact header (measurements summary)
            const compactHeader = this._buildCompactHeader();

            // Build clinical JSON
            const clinicalData = this._buildClinicalDataJSON();
            const clinicalJson = JSON.stringify(clinicalData, null, 2);

            // Call Gemini (tries multiple models, may throw if all quota-exceeded)
            let aiNarrative = null;
            let usedFallback = false;
            try {
                aiNarrative = await GeminiAI.generateNarrative(clinicalJson);
            } catch (aiErr) {
                const isQuota = /quota|rate.limit|resource.exhausted|429/i.test(aiErr.message);
                if (isQuota) {
                    if (!stillCurrent()) return;
                    usedFallback = true;
                    aiNarrative = this._buildNarrativeConclusion()
                        .replace('IMPRESIÓN DIAGNÓSTICA:\n', '');
                } else {
                    throw aiErr;
                }
            }

            if (!stillCurrent()) return;
            const conclusionHeader = usedFallback
                ? '\nIMPRESIÓN DIAGNÓSTICA (modo offline — cuota Gemini agotada)\n'
                : '\nIMPRESIÓN DIAGNÓSTICA:\n';

            let newReport = compactHeader + conclusionHeader + aiNarrative;
            if (window.GoogleSync) {
                const firma = GoogleSync.getFirma();
                if (firma) newReport += '\n\n' + firma;
            }
            document.getElementById('resultado').value = newReport;
            this._acceptCurrentReport(false);

            document.getElementById('mode_lista')?.classList.remove('mode-btn-active');
            document.getElementById('mode_narrativo')?.classList.remove('mode-btn-active');

            this.showToast(usedFallback
                ? 'Cuota Gemini agotada — informe generado con lógica offline'
                : 'Informe generado con Gemini AI');
        } catch (err) {
            alert('Error al generar con IA: ' + err.message);
        } finally {
            if (btn && requestId === this._aiRequestId) { btn.disabled = false; btn.textContent = originalText; }
        }
    }

    /**
     * Copy dataset in TSV format for Excel
     */
    /**
     * Build the dataset row array (shared by copyDataset and saveStudy)
     */
    _buildDatasetRow() {
        this.calculateNow();
        if (!this._reportSnapshot || this._isReportStale() || !document.getElementById('resultado').value.trim()) {
            throw new Error('El informe está pendiente de actualizar o revisar antes de preparar los datos.');
        }
        // --- 1. Basic Data ---
        const fecha = new Date().toLocaleDateString('es-ES');
        const hc = document.getElementById('paciente_id').value || '-';
        const edad = document.getElementById('edad').value || '-';
        const sexo = document.getElementById('sexo').value;
        const sc = document.getElementById('sc_display').value || '-';
        const ritmo = document.getElementById('ritmo').value;
        const cond = document.getElementById('conduccion').value;

        // --- 2. Ventriculo Izquierdo ---
        const ddvi = document.getElementById('ddvi').value || '-';
        const masa = this.state.lvMassIndex > 0 ? this.state.lvMassIndex.toFixed(0) : '-';
        const geo = this.state.geometry || '-';
        const fey = document.getElementById('fevi').value || '-';
        const mot = document.getElementById('motilidad_global').value;

        // --- 3. Diastolic / Auriculas ---
        const diastole = document.getElementById('diastole_text_hidden').value || 'Indeterminado';
        const ee = document.getElementById('ee_ratio_display').value || '-';
        const ea = document.getElementById('ea_ratio_display').value || '-';
        const volAi = document.getElementById('vol_ai').value || '-';

        // --- 4. Valvular Basics (Existing Cols) ---
        const eao = document.getElementById('ea_grado').value;
        const im = document.getElementById('im_grado').value;

        // --- 5. Right Heart (Existing Cols) ---
        const tapse = document.getElementById('tapse').value || '-';
        const psap = this.state.psap || '-';
        const paat = document.getElementById('paat').value || '-';

        // --- NEW PARAMETERS (Appended) ---

        // A. Estenosis Aortica
        const eaVmax = document.getElementById('ea_vmax')?.value || '-';
        const eaGrad = document.getElementById('ea_grad_medio')?.value || '-';
        const eaAva = document.getElementById('ea_ava')?.value || '-';
        const eaCoef = document.getElementById('ea_coef')?.value || '-';

        // B. Insuficiencia Aortica
        const iaGrado = document.getElementById('ia_grado')?.value || '-';
        const iaoVc = document.getElementById('iao_vc')?.value || '-';
        const iaoPht = document.getElementById('iao_pht')?.value || '-';
        const iaoRvol = document.getElementById('iao_rvol')?.value || '-';
        const iaoEroa = document.getElementById('iao_eroa')?.value || '-';
        const iaoAlcance = document.getElementById('iao_jet_alcance')?.value || '-';
        const iaoReverso = document.getElementById('iao_flujo_reverso')?.checked ? 'Si' : 'No';

        // C. Valvula Mitral (Extended)
        const emGrado = document.getElementById('em_grado')?.value || '-';
        const emGrad = document.getElementById('em_grad_medio')?.value || '-';
        const emAreaPht = document.getElementById('em_area_pht')?.value || '-';
        const imOre = document.getElementById('im_ore')?.value || '-'; // PISA
        const imVr = document.getElementById('im_vr')?.value || '-';   // PISA

        // D. Motilidad Detallada (Segmental) - Versión Corta y Práctica
        let motDetalle = '-';
        if (this.motility) {
            if (this.motility.pattern && this.motility.pattern !== 'none') {
                // If special pattern is selected, prioritize the pattern name
                const patternData = (typeof MotilityModel !== 'undefined' && MotilityModel.PATTERNS) ? MotilityModel.PATTERNS[this.motility.pattern] : null;
                if (patternData && patternData.name) {
                    motDetalle = `Patrón: ${patternData.name}`;
                } else if (this.motility.generateConclusion) {
                    motDetalle = this.motility.generateConclusion().replace(/\.$/, '');
                }
            } else if (this.motility.generateConclusion) {
                // Otherwise, use the smart territory conclusion
                let territoryStr = this.motility.generateConclusion();
                if (territoryStr) {
                    motDetalle = territoryStr.replace(/\.$/, '');
                }
            }

            // Append WMSI for completeness if altered
            if (motDetalle !== '-' && this.motility.calculateWMSI) {
                const wmsi = this.motility.calculateWMSI();
                if (wmsi && parseFloat(wmsi) > 1.00) {
                    motDetalle += ` (WMSI: ${wmsi})`;
                }
            }
        }

        // Tab-separated values (Restructured & Grouped for Excel)
        const row = [
            // 1. Datos Filiatorios y Biometría (9)
            fecha, hc, edad, sexo,
            document.getElementById('peso').value || '-',
            document.getElementById('altura').value || '-',
            this.state.bmi ? this.state.bmi.toFixed(1) : '-',
            sc,
            ritmo,

            // 2. Antecedentes (7)
            cond,
            document.getElementById('ant_hta').checked ? 'Si' : 'No',
            document.getElementById('ant_isquemia').checked ? 'Si' : 'No',
            document.getElementById('ant_crm').checked ? 'Si' : 'No',
            document.getElementById('ant_epoc').checked ? 'Si' : 'No',
            document.getElementById('ant_fa').checked ? 'Si' : 'No',
            document.getElementById('ant_marcapasos').checked ? 'Si' : 'No',

            // 3. Ventrículo Izquierdo (7)
            document.getElementById('siv').value || '-',
            document.getElementById('pp').value || '-',
            ddvi,
            document.getElementById('dsvi').value || '-',
            masa,
            this.state.rwt ? this.state.rwt.toFixed(2) : '-',
            geo,

            // 4. Función Sistólica y Motilidad Regional (3)
            fey,
            mot,
            motDetalle, // Describe territorio afectado

            // 5. Función Diastólica y Aurícula Izquierda (4)
            diastole,
            ee,
            ea,
            volAi,

            // 6. Válvula Aórtica (EAo y IAo) (12)
            eao, // Grado EAo
            eaVmax,
            eaGrad,
            eaAva,
            eaCoef,
            iaGrado, // Grado IAo
            iaoVc,
            iaoPht,
            iaoRvol,
            iaoEroa,
            iaoAlcance,
            iaoReverso,

            // 7. Válvula Mitral (EM e IM) (6)
            emGrado, // Grado EM
            emGrad,
            emAreaPht,
            im, // Grado IM
            imOre,
            imVr,

            // 8. Cavidades Derechas y Hemodinamia (7)
            document.getElementById('ad_estado')?.value || '-',
            document.getElementById('ad_area')?.value || '-',
            document.getElementById('vd_estado')?.value || '-',
            document.getElementById('vd_basal')?.value || '-',
            tapse,
            document.getElementById('s_prima_vd')?.value || '-',
            psap,

            // 9. Válvula Tricúspide (IT) (5)
            document.getElementById('it_grado').value, // Grado IT
            document.getElementById('it_vc') ? (document.getElementById('it_vc').value || '-') : '-',
            document.getElementById('it_ore') ? (document.getElementById('it_ore').value || '-') : '-',
            document.getElementById('it_vr') ? (document.getElementById('it_vr').value || '-') : '-',
            document.getElementById('it_flujo_hep').value,

            // 10. Prótesis Valvulares (9)
            document.getElementById('prot_check')?.checked ? 'Si' : 'No',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_posicion')?.value || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_tipo')?.options[document.getElementById('prot_tipo').selectedIndex]?.text || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_numero')?.value || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_vmax')?.value || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_gm')?.value || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_dvi_disp')?.textContent || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_ieoa_disp')?.textContent || '-') : '-',
            document.getElementById('prot_check')?.checked ? (document.getElementById('prot_insuficiencia')?.options[document.getElementById('prot_insuficiencia').selectedIndex]?.text || '-') : '-',

            // 11. Hallazgos Especiales y Pericardio (4)
            document.getElementById('asia_check').checked ? (document.getElementById('asia_excursion').value || '-') : '-',
            document.getElementById('asia_check').checked ? ({
                'no': 'No',
                'color': 'Doppler Color',
                'burbujas_basal': 'Burbujas (+)',
                'burbujas_valsalva': 'Burbujas (Valsalva)'
            }[document.getElementById('asia_shunt').value] || '-') : '-',
            document.getElementById('pe_presente').checked ? (document.getElementById('pe_tamano').value || '-') : '0',
            (document.getElementById('pe_presente').checked &&
                (
                    (document.getElementById('pe_colapso_ad').checked ? 1 : 0) +
                    (document.getElementById('pe_colapso_vd').checked ? 1 : 0) +
                    (document.getElementById('pe_variacion_flujo').checked ? 1 : 0) +
                    (document.getElementById('pe_vci_dilatada').checked ? 1 : 0)
                ) >= 2) ? 'Si' : 'No',

            // 12. Doppler Diastólico Extendido (7)
            document.getElementById('onda_e')?.value || '-',
            document.getElementById('onda_a')?.value || '-',
            document.getElementById('onda_e_prime_septal')?.value || '-',
            document.getElementById('onda_e_prime_lateral')?.value || '-',
            document.getElementById('triv')?.value || '-',
            document.getElementById('td')?.value || '-',
            document.getElementById('diast_lars')?.value || '-',

            // 13. IM — Vena Contracta (1)
            document.getElementById('im_vc')?.value || '-',

            // 14. IT — Velocidad máxima (1)
            document.getElementById('vel_it')?.value || '-',

            // 15. Pericardio — Distribución (1)
            (() => {
                if (!document.getElementById('pe_presente')?.checked) return '-';
                const el = document.getElementById('pe_ubicacion');
                return el ? (el.options[el.selectedIndex]?.text || '-') : '-';
            })(),

            // 16. Informe completo (para el dashboard) (1)
            // Se guarda el texto tal como está en pantalla — incluidas las ediciones
            // manuales y el modo elegido. Sólo si no hay informe generado se reconstruye.
            (() => {
                const enPantalla = document.getElementById('resultado')?.value || '';
                if (enPantalla.trim()) return enPantalla;
                try {
                    return this._buildNarrativeConclusion ? this._buildNarrativeConclusion() : '-';
                } catch (e) {
                    return '-';
                }
            })(),

            // 17. Antecedentes adicionales y observaciones (4) — al final de la fila
            document.getElementById('ant_atc')?.checked ? 'Si' : 'No',
            document.getElementById('ant_rva')?.checked ? 'Si' : 'No',
            document.getElementById('ant_rvm')?.checked ? 'Si' : 'No',
            document.getElementById('ant_libre')?.value?.trim() || '-',

            // 18. Institución (1) — no forma parte del informe
            window.GoogleSync?.getInstitucion?.() || '-',
        ];
        return row;
    }

    async copyDataset() {
        if (!await this._ensureReportCurrent()) return;
        const row = this._buildDatasetRow();
        const tsv = row.join('\t');
        try {
            await navigator.clipboard.writeText(tsv);
            this.showToast(`✅ Dataset copiado (${row.length} columnas). Pegue en Excel.`);
        } catch (err) {
            alert('✅ Dataset copiado al portapapeles');
        }
    }

    async saveStudy() {
        try {
            if (!await this._ensureReportCurrent()) return;
            const row = this._buildDatasetRow();
            const hc  = document.getElementById('paciente_id').value || '(sin ID)';

            if (!window.GoogleSync || !GoogleSync.isConfigured()) {
                this.showToast('⚠️ No se envió el estudio: falta la URL de Apps Script. Cargala en ⚙️ Configuración. El informe sigue disponible para copiar.');
                return;
            }

            const btn = document.getElementById('btn_save_study');
            if (btn) btn.disabled = true;
            try {
                // Mismo contenido = mismo ID: reintentar no duplica la fila.
                try { this.refreshInstitucion(); } catch (e) {} // si la app quedó abierta de un día para otro
                const key = JSON.stringify(row);
                if (!this._lastSave || this._lastSave.key !== key) {
                    this._lastSave = { key, id: GoogleSync.newStudyId?.() || '' };
                }
                const result = await GoogleSync.send(row, this._lastSave.id) || {};
                if (result.confirmed && result.duplicate) {
                    this.showToast(`✅ Ya estaba guardado en Google Sheets — ${hc} (no se duplicó)`, 5000);
                } else if (result.confirmed) {
                    this.showToast(`✅ Guardado confirmado en Google Sheets — ${hc}`, 5000);
                } else {
                    this.showToast(`⚠️ Enviado, pero sin confirmación — ${hc}. Mirá la última fila de la planilla antes de volver a guardar.`, 10000);
                }
            } catch (err) {
                this.showToast(`⚠️ Error al guardar: ${err.message}`);
            } finally {
                if (btn) btn.disabled = false;
            }
        } catch (err) {
            this.showToast(`❌ Error: ${err.message}`);
            console.error('saveStudy error:', err);
        }
    }

    /**
     * Desplegable de institución, siempre visible al lado de Ventana Acústica.
     * La lista vive solo en este navegador; se amplía desde el mismo desplegable
     * («＋ Agregar institución…») o desde ⚙️. La elegida queda fija todo el día
     * (también tras «Borrar todo» o recargar) y al día siguiente se vuelve a elegir.
     */
    refreshInstitucion() {
        const select = document.getElementById('institucion');
        if (!select || !window.GoogleSync) return;
        const lista = GoogleSync.getInstituciones();
        select.replaceChildren(
            new Option(lista.length ? 'Elegir…' : 'Sin instituciones cargadas', ''),
            ...lista.map(n => new Option(n, n)),
            new Option('＋ Agregar institución…', '__nueva__'));
        select.value = GoogleSync.getInstitucion();
        select.classList.toggle('falta-elegir', !select.value);
        if (select.dataset.listo) return;
        select.dataset.listo = '1';

        const caja = document.getElementById('institucion_nueva');
        const nombre = document.getElementById('institucion_nombre');
        const cerrar = () => { caja.hidden = true; nombre.value = ''; select.value = GoogleSync.getInstitucion(); };
        const agregar = () => {
            const n = nombre.value.trim();
            if (!n) { nombre.focus(); return; }
            GoogleSync.setInstituciones([...GoogleSync.getInstituciones(), n].join('\n'));
            GoogleSync.setInstitucion(n);
            caja.hidden = true; nombre.value = '';
            this.refreshInstitucion();
            this.showToast?.(`Institución agregada: ${n}`);
        };
        select.addEventListener('change', () => {
            if (select.value === '__nueva__') { caja.hidden = false; nombre.focus(); return; }
            GoogleSync.setInstitucion(select.value);
            select.classList.toggle('falta-elegir', !select.value);
        });
        document.getElementById('institucion_agregar').addEventListener('click', agregar);
        document.getElementById('institucion_cancelar').addEventListener('click', cerrar);
        nombre.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); agregar(); }
            if (e.key === 'Escape') cerrar();
        });
    }

    refreshConfiguredAccess() {
        this.refreshInstitucion();
        const sheet = document.getElementById('btn_view_sheet');
        if (sheet) sheet.hidden = !GoogleSync.safeWebUrl(GoogleSync.getSheetUrl());
        const gemini = document.getElementById('mode_ia');
        if (gemini) gemini.hidden = !window.GeminiAI?.getKey();
        const groqKey = GoogleSync.getOptional('groq_api_key');
        if (groqKey && !window.aiAssistant && window.AIAssistant) window.aiAssistant = new AIAssistant();
        if (window.aiAssistant) {
            window.aiAssistant.apiKey = groqKey;
            const button = document.getElementById('ai-assistant-btn');
            if (button) button.hidden = !groqKey;
            if (!groqKey) window.aiAssistant.panel.style.display = 'none';
        }
        for (const id of ['personal_ai_1', 'personal_ai_2']) {
            const link = document.getElementById(id);
            if (!link) continue;
            const url = GoogleSync.safeWebUrl(GoogleSync.getOptional(id));
            link.hidden = !url;
            if (url) link.href = url; else link.removeAttribute('href');
        }
    }

    showSyncSetupModal() {
        document.getElementById('sync-setup-modal')?.remove();

        const modal = document.createElement('div');
        modal.id = 'sync-setup-modal';
        modal.style.cssText = `
            position:fixed;inset:0;background:rgba(0,0,0,0.55);z-index:9998;
            display:flex;align-items:center;justify-content:center;padding:1rem;
        `;

        const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
        const currentUrl      = window.GoogleSync ? GoogleSync.getUrl() : '';
        const currentSheetUrl = window.GoogleSync ? GoogleSync.getSheetUrl() : '';
        const currentDoctor   = window.GoogleSync ? GoogleSync.getDoctor() : '';
        const currentMat      = window.GoogleSync ? GoogleSync.getMatricula() : '';
        const firmaEnabled    = window.GoogleSync ? GoogleSync.isFirmaEnabled() : false;

        modal.innerHTML = `
        <div style="background:#fff;border-radius:12px;padding:1.75rem;width:min(680px,95vw);
                    max-height:85vh;overflow-y:auto;box-shadow:0 8px 40px rgba(0,0,0,0.25);">
            <h3 style="margin:0 0 0.25rem;font-size:1.1rem;color:#111827;">⚙️ Configuración</h3>

            <p style="margin:0 0 1rem;font-size:0.875rem;font-weight:600;color:#374151;">Google Sheets</p>

            <label style="font-size:0.875rem;font-weight:600;color:#374151;display:block;margin-bottom:0.4rem;">
                URL del Web App (Apps Script)
            </label>
            <div style="display:flex;gap:0.5rem;margin-bottom:1rem;">
                <input id="sync-url-input" type="text" value="${escape(currentUrl)}"
                    placeholder="https://script.google.com/macros/s/.../exec"
                    style="flex:1;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;font-size:0.875rem;">
            </div>

            <label style="font-size:0.875rem;font-weight:600;color:#374151;display:block;margin-bottom:0.4rem;">
                URL de tu Google Sheet (para abrir directo)
            </label>
            <div style="display:flex;gap:0.5rem;margin-bottom:1.25rem;">
                <input id="sync-sheet-url-input" type="text" value="${escape(currentSheetUrl)}"
                    placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                    style="flex:1;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;font-size:0.875rem;">
            </div>

            <p>Configuración local de este navegador. No se comparte con otros equipos.</p>
            <label for="sheet-csv-url">URL CSV del dashboard (opcional)</label>
            <input id="sheet-csv-url" type="url" value="${escape(GoogleSync.getOptional('ecodoppler_sheet_csv_url'))}">
            <label for="instituciones-input">Instituciones donde hacés estudios (una por línea)</label>
            <textarea id="instituciones-input" rows="4">${escape(GoogleSync.getInstituciones().join('\n'))}</textarea>
            <p>También podés agregarlas desde el desplegable «Institución» en Datos del Paciente. Para quitar una, borrala de esta lista. Se guardan en la columna «Institución» y no cambian el informe.</p>
            <label for="panel-key-input">Clave del panel (recomendado)</label>
            <input id="panel-key-input" type="password" autocomplete="off" value="${escape(GoogleSync.getOptional('ecodoppler_panel_key'))}">
            <p>Con esta clave el panel lee los estudios desde tu Apps Script, sin publicar la planilla. La clave se genera una sola vez ejecutando <code>crearClavePanel</code> en el editor de Apps Script (código de abajo). Si está cargada, el panel la usa en lugar de la URL CSV.</p>
            <p>No publiques una planilla con datos identificatorios para obtener esta URL. Podés importar un archivo local en el dashboard.</p>
            <label for="groq-config-key">API key de Groq (opcional)</label>
            <input id="groq-config-key" type="password" autocomplete="off" value="${escape(GoogleSync.getOptional('groq_api_key'))}">
            <label for="personal-ai-1">Enlace personal de IA 1 (opcional, HTTPS)</label>
            <input id="personal-ai-1" type="url" value="${escape(GoogleSync.getOptional('personal_ai_1'))}">
            <label for="personal-ai-2">Enlace personal de IA 2 (opcional, HTTPS)</label>
            <input id="personal-ai-2" type="url" value="${escape(GoogleSync.getOptional('personal_ai_2'))}">
            <hr style="border:none;border-top:1px solid #e5e7eb;margin:1rem 0;">
            <p style="margin:0 0 0.5rem;font-size:0.875rem;font-weight:600;color:#374151;">Gemini IA</p>
            <p style="margin:0 0 0.5rem;font-size:0.8rem;color:#6b7280;">
                API Key de Google Gemini para generar informes narrativos con IA.
                Obtené tu key en <strong>aistudio.google.com</strong> → "Get API Key".
            </p>
            <div style="display:flex;gap:0.5rem;margin-bottom:1.25rem;">
                <input id="gemini-key-input" type="password"
                    value="${escape(window.GeminiAI ? GeminiAI.getKey() : '')}"
                    placeholder="AIza..."
                    style="flex:1;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;font-size:0.875rem;">
                <button id="gemini-toggle-key"
                    style="border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;background:#f9fafb;cursor:pointer;font-size:0.8rem;white-space:nowrap;">
                    Mostrar
                </button>
            </div>

            <hr style="border:none;border-top:1px solid #e5e7eb;margin:1rem 0;">
            <p style="margin:0 0 0.75rem;font-size:0.875rem;font-weight:600;color:#374151;">Firma en informe</p>

            <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.75rem;">
                <input type="checkbox" id="firma-enabled" ${firmaEnabled ? 'checked' : ''}
                    style="width:16px;height:16px;cursor:pointer;">
                <label for="firma-enabled" style="font-size:0.875rem;color:#374151;cursor:pointer;">
                    Incluir firma al final del informe
                </label>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-bottom:1.25rem;">
                <div>
                    <label style="font-size:0.8rem;color:#6b7280;display:block;margin-bottom:0.3rem;">Nombre y apellido</label>
                    <input id="firma-nombre" type="text" value="${escape(currentDoctor)}"
                        placeholder="Nombre del profesional"
                        style="width:100%;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;font-size:0.875rem;box-sizing:border-box;">
                </div>
                <div>
                    <label style="font-size:0.8rem;color:#6b7280;display:block;margin-bottom:0.3rem;">Matrícula</label>
                    <input id="firma-matricula" type="text" value="${escape(currentMat)}"
                        placeholder="Matrícula profesional"
                        style="width:100%;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 0.75rem;font-size:0.875rem;box-sizing:border-box;">
                </div>
            </div>

            <details style="margin-bottom:1rem;">
                <summary style="cursor:pointer;font-size:0.875rem;font-weight:600;color:#1e40af;margin-bottom:0.75rem;">
                    📋 Instrucciones de configuración (clic para expandir)
                </summary>
                <ol style="font-size:0.82rem;color:#374151;line-height:1.7;padding-left:1.2rem;margin:0.5rem 0;">
                    <li>Abrí tu <strong>Google Sheet</strong> (creá uno nuevo si no tenés).</li>
                    <li>Andá a <strong>Extensiones → Apps Script</strong>.</li>
                    <li>Borrá el código de ejemplo y pegá el código de abajo.</li>
                    <li>Guardá el proyecto (Ctrl+S).</li>
                    <li>Hacé clic en <strong>Implementar → Nueva implementación</strong>.</li>
                    <li>Tipo: <strong>Aplicación web</strong>.</li>
                    <li>Ejecutar como: <strong>Yo</strong>. Quién tiene acceso: <strong>Cualquier usuario</strong>.</li>
                    <li>Copiá la <strong>URL de la aplicación web</strong> y pegala arriba.</li>
                </ol>
            </details>

            <label style="font-size:0.8rem;font-weight:600;color:#374151;display:block;margin-bottom:0.4rem;">
                Código para Apps Script:
            </label>
            <textarea readonly rows="18"
                style="width:100%;font-family:monospace;font-size:0.75rem;border:1px solid #d1d5db;
                       border-radius:6px;padding:0.75rem;background:#f9fafb;resize:none;box-sizing:border-box;color:#111827;"
            >${window.GoogleSync ? GoogleSync.scriptCode() : ''}</textarea>

            <div id="sync-test-result" style="display:none;padding:0.5rem 0.75rem;border-radius:6px;font-size:0.85rem;margin-top:0.75rem;"></div>

            <div style="display:flex;justify-content:flex-end;gap:0.5rem;margin-top:1rem;flex-wrap:wrap;">
                <button id="sync-save-btn"
                    style="background:#10b981;color:#fff;border:none;border-radius:6px;padding:0.5rem 1rem;cursor:pointer;font-size:0.875rem;white-space:nowrap;">
                    💾 Guardar
                </button>
                <button id="sync-test-btn"
                    style="background:#f59e0b;color:#fff;border:none;border-radius:6px;padding:0.5rem 1rem;cursor:pointer;font-size:0.875rem;">
                    🔗 Probar Conexión
                </button>
                <button id="sync-copy-code"
                    style="background:#6366f1;color:#fff;border:none;border-radius:6px;padding:0.5rem 1rem;cursor:pointer;font-size:0.875rem;">
                    📋 Copiar Código
                </button>
                <button id="sync-close"
                    style="background:#f3f4f6;color:#374151;border:1px solid #d1d5db;border-radius:6px;padding:0.5rem 1rem;cursor:pointer;font-size:0.875rem;">
                    Cerrar
                </button>
            </div>
        </div>`;

        document.body.appendChild(modal);

        document.getElementById('sync-close').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

        // Gemini key visibility toggle
        const geminiKeyInput  = document.getElementById('gemini-key-input');
        const geminiToggleBtn = document.getElementById('gemini-toggle-key');
        if (geminiToggleBtn && geminiKeyInput) {
            geminiToggleBtn.addEventListener('click', () => {
                const show = geminiKeyInput.type === 'password';
                geminiKeyInput.type = show ? 'text' : 'password';
                geminiToggleBtn.textContent = show ? 'Ocultar' : 'Mostrar';
            });
        }

        document.getElementById('sync-save-btn').addEventListener('click', () => {
            const url = document.getElementById('sync-url-input').value.trim();
            if (url && !GoogleSync.validScriptUrl(url)) {
                alert('⚠️ La URL del script debe ser de Google Apps Script (https://script.google.com/...)');
                return;
            }
            const optionalUrls = [
                ['ecodoppler_sheet_csv_url', 'sheet-csv-url'],
                ['personal_ai_1', 'personal-ai-1'], ['personal_ai_2', 'personal-ai-2']
            ];
            const sheetValue = document.getElementById('sync-sheet-url-input').value.trim();
            if ([sheetValue, ...optionalUrls.map(([, id]) => document.getElementById(id).value.trim())]
                .some(value => value && !GoogleSync.safeWebUrl(value))) {
                alert('Usá enlaces HTTPS válidos, sin usuario ni contraseña en la URL.');
                return;
            }
            if (url) GoogleSync.setUrl(url);
            optionalUrls.forEach(([key, id]) => GoogleSync.setOptional(key, document.getElementById(id).value));
            GoogleSync.setOptional('groq_api_key', document.getElementById('groq-config-key').value);
            GoogleSync.setOptional('ecodoppler_panel_key', document.getElementById('panel-key-input').value);
            GoogleSync.setInstituciones(document.getElementById('instituciones-input').value);
            const sheetUrl = document.getElementById('sync-sheet-url-input').value.trim();
            GoogleSync.setSheetUrl(sheetUrl);
            GoogleSync.setDoctor(document.getElementById('firma-nombre').value);
            GoogleSync.setMatricula(document.getElementById('firma-matricula').value);
            GoogleSync.setFirmaEnabled(document.getElementById('firma-enabled').checked);
            // Save Gemini API key
            const geminiKey = document.getElementById('gemini-key-input')?.value?.trim();
            if (window.GeminiAI) GeminiAI.setKey(geminiKey || '');
            this.refreshConfiguredAccess();
            this.showToast('✅ Configuración guardada.');
            modal.remove();
        });

        document.getElementById('sync-test-btn').addEventListener('click', () => {
            const resultDiv = document.getElementById('sync-test-result');
            const urlInput  = document.getElementById('sync-url-input').value.trim();

            if (!urlInput) {
                resultDiv.style.cssText = 'display:block;padding:0.5rem 0.75rem;border-radius:6px;background:#fef3c7;color:#92400e;font-size:0.85rem;margin-top:0.75rem;';
                resultDiv.textContent = '⚠️ Ingresá la URL primero y guardala.';
                return;
            }

            if (!GoogleSync.validScriptUrl(urlInput)) {
                resultDiv.style.display = 'block';
                resultDiv.textContent = 'Ingresá una URL válida de Apps Script terminada en /exec.';
                return;
            }
            GoogleSync.setUrl(urlInput);
            const testUrl = GoogleSync.testUrl();
            window.open(testUrl, '_blank', 'noopener,noreferrer');

            resultDiv.style.cssText = 'display:block;padding:0.5rem 0.75rem;border-radius:6px;background:#dbeafe;color:#1e40af;font-size:0.83rem;margin-top:0.75rem;line-height:1.5;';
            resultDiv.innerHTML = '🔗 Se abrió una pestaña con la URL de prueba.<br>Si ves <code style="background:#e0e7ff;padding:0 3px;border-radius:3px;">{"status":"ok"}</code> → el script responde; esto no confirma un guardado.<br>Si ves un error → copiá el texto y compartilo.';
        });

        document.getElementById('sync-copy-code').addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(GoogleSync.scriptCode());
                this.showToast('✅ Código copiado al portapapeles');
            } catch { alert('Seleccioná y copiá el código manualmente.'); }
        });
    }

    showStudiesModal() {
        if (!window.StudyStorage) return;
        const studies = StudyStorage.getAll();

        // Remove existing modal
        document.getElementById('studies-modal')?.remove();

        const modal = document.createElement('div');
        modal.id = 'studies-modal';
        modal.style.cssText = `
            position:fixed;inset:0;background:rgba(0,0,0,0.5);z-index:9995;
            display:flex;align-items:center;justify-content:center;padding:1rem;
        `;

        const box = document.createElement('div');
        box.style.cssText = `
            background:#fff;border-radius:12px;padding:1.5rem;
            width:min(900px,95vw);max-height:80vh;display:flex;flex-direction:column;
            box-shadow:0 8px 40px rgba(0,0,0,0.25);
        `;

        // Header
        const header = document.createElement('div');
        header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;';
        header.innerHTML = `
            <h3 style="margin:0;font-size:1.1rem;color:#111827;">
                📊 Historial de Estudios <span style="font-weight:normal;color:#6b7280;">(${studies.length} registro${studies.length !== 1 ? 's' : ''})</span>
            </h3>
            <div style="display:flex;gap:0.5rem;">
                <button id="sm-export" style="background:#10b981;color:#fff;border:none;border-radius:6px;padding:0.4rem 0.9rem;cursor:pointer;font-size:0.875rem;">⬇️ Exportar CSV</button>
                <button id="sm-clear" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:0.4rem 0.9rem;cursor:pointer;font-size:0.875rem;">🗑️ Borrar Todo</button>
                <button id="sm-close" style="background:#f3f4f6;color:#374151;border:1px solid #d1d5db;border-radius:6px;padding:0.4rem 0.9rem;cursor:pointer;font-size:0.875rem;">✕ Cerrar</button>
            </div>
        `;

        // Table
        const tableWrap = document.createElement('div');
        tableWrap.style.cssText = 'overflow:auto;flex:1;';

        if (!studies.length) {
            tableWrap.innerHTML = '<p style="text-align:center;color:#6b7280;padding:2rem;">No hay estudios guardados.</p>';
        } else {
            const H = StudyStorage.HEADERS;
            // Show key columns: Fecha(0), HC(1), Edad(2), Sexo(3), FEy(23), Geometría(26), Diástole(27), PSAP(40)
            const COLS = [0, 1, 2, 3, 23, 26, 27, 40];

            let html = `<table style="width:100%;border-collapse:collapse;font-size:0.82rem;">
                <thead><tr style="background:#f9fafb;position:sticky;top:0;">
                    ${COLS.map(i => `<th style="padding:0.5rem 0.75rem;text-align:left;border-bottom:2px solid #e5e7eb;white-space:nowrap;color:#374151;">${H[i]}</th>`).join('')}
                    <th style="padding:0.5rem;border-bottom:2px solid #e5e7eb;"></th>
                </tr></thead><tbody>`;

            studies.forEach((s, idx) => {
                const bg = idx % 2 === 0 ? '#fff' : '#f9fafb';
                html += `<tr style="background:${bg};">
                    ${COLS.map(i => `<td style="padding:0.45rem 0.75rem;border-bottom:1px solid #e5e7eb;">${s.row?.[i] ?? '-'}</td>`).join('')}
                    <td style="padding:0.45rem 0.5rem;border-bottom:1px solid #e5e7eb;">
                        <button onclick="StudyStorage.delete(${s.id});window.UIController.showStudiesModal();"
                            style="background:none;border:none;cursor:pointer;color:#ef4444;font-size:1rem;" title="Eliminar">🗑️</button>
                    </td>
                </tr>`;
            });

            html += '</tbody></table>';
            tableWrap.innerHTML = html;
        }

        box.appendChild(header);
        box.appendChild(tableWrap);
        modal.appendChild(box);
        document.body.appendChild(modal);

        // Events
        document.getElementById('sm-close').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

        document.getElementById('sm-export').addEventListener('click', () => {
            if (!StudyStorage.exportCSV()) {
                this.showToast('⚠️ No hay estudios para exportar.');
            }
        });

        document.getElementById('sm-clear').addEventListener('click', () => {
            if (confirm(`¿Borrar los ${studies.length} estudios guardados? Esta acción no se puede deshacer.`)) {
                StudyStorage.clear();
                modal.remove();
                this.showToast('🗑️ Historial borrado.');
            }
        });
    }

    /**
     * Validate ASIA Excursion
     * @param {string} val - Excursion in mm
     */
    validateASIA(val) {
        const feedback = document.getElementById('asia_feedback');
        if (!feedback) return;

        const num = parseFloat(val);
        if (!val || isNaN(num) || num <= 0) {
            feedback.style.display = 'none';
            return;
        }

        feedback.style.display = 'block';
        feedback.className = 'qc-alert'; // Base class

        if (num >= 10) {
            // Green Style for ASIA Positive
            feedback.style.backgroundColor = '#dcfce7';
            feedback.style.color = '#166534';
            feedback.style.borderLeft = '4px solid #22c55e';
            feedback.innerHTML = '<strong>✅ Criterio de ASIA cumplido</strong> (≥10mm)';
        } else {
            // Grey Style for Hypermobile
            feedback.style.backgroundColor = '#f3f4f6';
            feedback.style.color = '#4b5563';
            feedback.style.borderLeft = '4px solid #9ca3af';
            feedback.innerHTML = 'ℹ️ Septum hipermóvil (No aneurismático)';
        }
    }

    /**
     * Validate Pericardium Size
     */
    validatePericardium(size) {
        const feedback = document.getElementById('pe_feedback');
        if (!feedback) return;

        const val = parseFloat(size);

        // Hide if empty or 0
        if (isNaN(val) || size === '' || val === 0) {
            feedback.style.display = 'none';
            feedback.className = 'validation-badge badge-none';
            return;
        }

        // Show if valid
        feedback.style.display = 'inline-block';

        if (val < 10) {
            feedback.className = 'validation-badge badge-success';
            feedback.textContent = 'Derrame Leve (<10mm)';
        } else if (val < 20) {
            feedback.className = 'validation-badge badge-warning';
            feedback.textContent = 'Derrame Moderado (10-20mm)';
        } else {
            feedback.className = 'validation-badge badge-danger';
        }
    }

    /**
     * Set Tricuspid Values (Quick Fill)
     * @param {string} grade - leve, moderada, severa, masiva, torrencial
     */
    setTricuspidValues(grade) {
        // Delegated to TricuspidRegurgitationModule
        if (window.tricuspidRegurgitation) {
            window.tricuspidRegurgitation.fillPreset(grade);
        }
    }

    /**
     * Color-code the it_grado selector based on selected severity
     */
    updateITGradeColor() {
        const el = document.getElementById('it_grado');
        if (!el) return;
        const colors = {
            'no_valorable': { bg: '',        text: '' },
            'leve':         { bg: '#dcfce7', text: '#15803d' },
            'moderada':     { bg: '#fef9c3', text: '#854d0e' },
            'severa':       { bg: '#fecaca', text: '#b91c1c' },
            'masiva':       { bg: '#881337', text: '#ffffff' },
            'torrencial':   { bg: '#4c0519', text: '#ffe4e6' },
        };
        const c = colors[el.value] || { bg: '', text: '' };
        el.style.backgroundColor = c.bg;
        el.style.color           = c.text;
    }

    /**
     * Color-code individual IT input fields based on severity thresholds (ACC/AHA 2021)
     * Called from validateTricuspidSeverity() on every value change.
     */
    colorITInputs() {
        // [moderada, severa, masiva, torrencial] thresholds per field
        const fields = [
            { id: 'it_vc',  t: [3,    7,    14,   21  ] },
            { id: 'it_ore', t: [0.20, 0.40, 0.60, 0.80] },
            { id: 'it_vr',  t: [30,   45,   60,   75  ] },
        ];
        // Colors: [leve, moderada, severa, masiva, torrencial]
        const palette = [
            { border: '#86efac', bg: '#f0fdf4' },   // leve — verde
            { border: '#fde047', bg: '#fefce8' },   // moderada — amarillo
            { border: '#fca5a5', bg: '#fff5f5' },   // severa — rojo claro
            { border: '#f43f5e', bg: '#fff1f2' },   // masiva — rojo
            { border: '#9f1239', bg: '#ffe4e6' },   // torrencial — granate
        ];

        fields.forEach(({ id, t }) => {
            const el = document.getElementById(id);
            if (!el) return;
            const val = parseFloat(el.value);
            if (isNaN(val) || el.value === '') {
                el.style.borderColor = '';
                el.style.backgroundColor = '';
                return;
            }
            let level = 0;
            if      (val >= t[3]) level = 4;
            else if (val >= t[2]) level = 3;
            else if (val >= t[1]) level = 2;
            else if (val >= t[0]) level = 1;

            el.style.borderColor     = palette[level].border;
            el.style.backgroundColor = palette[level].bg;
        });
    }

    /**
     * Validate Tricuspid Severity (Advanced QC)
     */
    validateTricuspidSeverity() {
        const feedback = document.getElementById('it_qc_badge');
        if (!feedback) return;

        this.colorITInputs();

        // Get values
        const vc = parseFloat(document.getElementById('it_vc').value) || 0;
        const ore = parseFloat(document.getElementById('it_ore').value) || 0;
        const rvol = parseFloat(document.getElementById('it_vr').value) || 0;
        const hep = document.getElementById('it_flujo_hep').value;

        // Reset if no data
        if (vc === 0 && ore === 0 && rvol === 0 && hep === 'normal') {
            feedback.style.display = 'none';
            return;
        }

        feedback.style.display = 'block';
        let grade = 'leve';
        let label = 'LEVE';
        let colorObj = { bg: '#dcfce7', text: '#15803d' }; // Green default

        // Check criteria (Order: Torrential -> Massive -> Severe -> Moderate -> Mild)
        // Torrential: VC >= 21 OR ORE >= 0.80 OR VR >= 75
        if (vc >= 21 || ore >= 0.80 || rvol >= 75) {
            grade = 'torrential';
            label = 'TORRENCIAL';
            colorObj = { bg: '#4c0519', text: '#ffe4e6' }; // Very Dark Red / Pink text
        }
        // Massive: VC 14-20 OR ORE 0.60-0.79 OR VR 60-74
        else if (vc >= 14 || ore >= 0.60 || rvol >= 60) {
            grade = 'massive';
            label = 'MASIVA';
            colorObj = { bg: '#881337', text: '#ffffff' }; // Dark Red / White text
        }
        // Severe: VC 7-13 OR ORE 0.40-0.59 OR VR 45-59 OR Hepatic Reversal
        else if (vc >= 7 || ore >= 0.40 || rvol >= 45 || hep === 'reverso') {
            grade = 'severe';
            label = 'SEVERA';
            colorObj = { bg: '#fecaca', text: '#b91c1c' }; // Red
        }
        // Moderate: VC 3-6.9 OR ORE 0.20-0.39 OR VR 30-44
        else if (vc >= 3 || ore >= 0.20 || rvol >= 30) {
            grade = 'moderate';
            label = 'MODERADA';
            colorObj = { bg: '#fef9c3', text: '#854d0e' }; // Yellow
        }

        // Mismatch check: compare computed grade vs selected grade in dropdown
        const gradeOrder = ['leve', 'moderada', 'severa', 'masiva', 'torrencial'];
        const gradeNameMap = { leve: 'leve', moderate: 'moderada', severe: 'severa', massive: 'masiva', torrential: 'torrencial' };
        const computedGradeName = gradeNameMap[grade] || 'leve';
        const selectedGrade = document.getElementById('it_grado')?.value;
        const computedIdx  = gradeOrder.indexOf(computedGradeName);
        const selectedIdx  = gradeOrder.indexOf(selectedGrade);
        const mismatch = selectedIdx >= 0 && computedIdx > selectedIdx;

        // Apply styles
        feedback.className = `severity-badge badge-${grade}`;
        let icon = grade === 'torrential' || grade === 'massive' ? '⚫' :
                   (grade === 'severe' ? '🔴' : (grade === 'moderate' ? '🟡' : '🟢'));
        feedback.textContent = mismatch
            ? `${icon} ${label} ⚠ (seleccionado: ${selectedGrade})`
            : `${icon} ${label}`;
        feedback.title = mismatch
            ? `Los criterios cuantitativos sugieren ${computedGradeName.toUpperCase()} pero el grado seleccionado es ${selectedGrade?.toUpperCase()}`
            : '';

        feedback.style.backgroundColor = mismatch ? '#fef3c7' : colorObj.bg;
        feedback.style.color           = mismatch ? '#92400e'  : colorObj.text;
        feedback.style.border          = mismatch ? '1px solid #f59e0b' : '';
    }

    /**
     * Calculate PISA Tricuspid (Advanced)
     * Formula: Flow = 6.28 * r^2 * Va
     */
    calculatePISATricuspid() {
        const r = parseFloat(document.getElementById('it_pisa_radio').value);
        const va = parseFloat(document.getElementById('it_pisa_va').value);
        const vmaxMs = parseFloat(document.getElementById('it_vel_max').value); // m/s
        const vti = parseFloat(document.getElementById('it_vti').value);

        if (isNaN(r) || isNaN(va) || isNaN(vmaxMs) || vmaxMs === 0) {
            alert('Ingrese Radio (mm), Va (cm/s) y Vmax (m/s) válidos');
            return;
        }

        // Flow (ml/s) = 6.28 * r^2 * Va
        // r in cm: r/10
        const flow = 6.28 * Math.pow(r / 10, 2) * va;

        // Vmax conversion: m/s -> cm/s (* 100)
        const vmaxCmS = vmaxMs * 100;

        // EROA (cm2) = Flow / Vmax
        const eroa = flow / vmaxCmS;

        document.getElementById('it_ore').value = eroa.toFixed(2);

        // RVol (ml) = EROA * VTI
        if (!isNaN(vti) && vti > 0) {
            const rvol = eroa * vti;
            document.getElementById('it_vr').value = rvol.toFixed(0);
        } else {
            document.getElementById('it_vr').value = '-';
        }

        // Trigger validation
        this.validateTricuspidSeverity();
    }

    // Reset all form fields
    /**
     * Borra el estudio en un solo clic, sin confirmación.
     *
     * Borra directo, sin preguntar, y deja la página como recién abierta: cada
     * campo vuelve a su valor de carga (no a vacío, porque varios arrancan con un
     * valor normal o una opción que no es la primera), se avisa a cada módulo para
     * que oculte sus cajas y badges, se vacía el informe y se sube al principio.
     * Unos segundos queda un "Deshacer" que devuelve el estudio tal como estaba.
     */
    resetAll() {
        const previo = this._snapshotEstudio();

        document.getElementById('report-conflict-dialog')?.remove();
        if (this.motility) this.motility.reset();
        sessionStorage.removeItem('motility-state');
        sessionStorage.removeItem('motility-pattern');

        this._resetStudyFields({ todo: true });
        // Avisar a los módulos deja coherente cada caja con su valor, pero algunas
        // se abren por un valor que viene de fábrica (IT "leve") y al abrir la app
        // están cerradas. Se vuelve a la vista exacta de la carga.
        this._restaurarVistaInicial();
        this.refreshInstitucion(); // la institución del día no se borra con el estudio

        this.reportEdited = false;
        this._reportSnapshot = null;
        this.calculateNow();

        window.scrollTo({ top: 0, behavior: 'smooth' });
        this._ofrecerDeshacerBorrado(previo);
    }

    /**
     * Foto de cómo se ve la página recién abierta: qué está visible, qué clases
     * tiene cada elemento y qué desplegables están abiertos. Se toma una sola vez,
     * al terminar de cargar, antes de que se toque nada.
     */
    _capturarVistaInicial() {
        if (this._vistaInicial) return;
        // Sólo el formulario del estudio: la botonera y el informe guardan
        // preferencias (modo Lista/Narrativo) que borrar no debe tocar.
        this._vistaInicial = [...document.querySelectorAll('section.card [id], section.card details')]
            .filter(el => !el.closest('.modal, dialog, section.action-buttons') &&
                          !el.closest('section.card')?.querySelector('#resultado'))
            .map(el => ({ el, display: el.style.display, clase: el.className, abierto: el.open }));
    }

    _restaurarVistaInicial() {
        (this._vistaInicial || []).forEach(v => {
            if (!v.el.isConnected) return;
            v.el.style.display = v.display;
            if (typeof v.clase === 'string' && v.el.className !== v.clase) v.el.className = v.clase;
            if (v.el.tagName === 'DETAILS') v.el.open = v.abierto;
        });
    }

    /** Guarda lo justo para poder devolver el estudio: campos y motilidad. */
    _snapshotEstudio() {
        return {
            campos: [...document.querySelectorAll('input, select, textarea')].map(el => ({
                el,
                value: el.value,
                checked: el.checked,
                selectedIndex: el.tagName === 'SELECT' ? el.selectedIndex : null
            })),
            motilidad: this.motility ? JSON.parse(JSON.stringify(this.motility.state)) : null,
            patron: this.motility ? this.motility.pattern : null,
            informeEditado: this.reportEdited
        };
    }

    _restaurarEstudio(previo) {
        // Igual que al borrar: primero todos los valores, después los avisos, y se
        // repite porque un módulo que gradúa solo puede pisar lo recién devuelto.
        const devolver = c => {
            if (!c.el.isConnected) return false;
            if (c.el.type === 'checkbox' || c.el.type === 'radio') {
                if (c.el.checked === c.checked) return false;
                c.el.checked = c.checked;
            } else if (c.el.tagName === 'SELECT') {
                if (c.el.selectedIndex === c.selectedIndex) return false;
                c.el.selectedIndex = c.selectedIndex;
            } else {
                if (c.el.value === c.value) return false;
                c.el.value = c.value;
            }
            return true;
        };
        for (let vuelta = 0; vuelta < 3; vuelta++) {
            const cambiados = previo.campos.filter(devolver).map(c => c.el);
            if (!cambiados.length) break;
            cambiados.forEach(el => {
                const evento = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio')
                    ? 'change' : 'input';
                el.dispatchEvent(new Event(evento, { bubbles: true }));
            });
        }
        if (this.motility && previo.motilidad) {
            this.motility.state = previo.motilidad;
            this.motility.pattern = previo.patron;
            this.motility.notifyListeners('all');
        }
        this.reportEdited = previo.informeEditado;
        this.calculateNow();
        this._acceptCurrentReport(previo.informeEditado);
        this.showToast('Estudio recuperado');
    }

    /** Barra de deshacer: se va sola si no la tocás. */
    _ofrecerDeshacerBorrado(previo, segundos = 10) {
        document.getElementById('undo-reset')?.remove();

        const barra = document.createElement('div');
        barra.id = 'undo-reset';
        barra.className = 'undo-bar';
        barra.setAttribute('role', 'status');
        barra.innerHTML = `
            <span>Estudio borrado.</span>
            <button type="button" class="undo-bar__btn">Deshacer</button>`;

        let temporizador;
        const cerrar = () => { clearTimeout(temporizador); barra.remove(); };
        barra.querySelector('.undo-bar__btn').addEventListener('click', () => {
            cerrar();
            this._restaurarEstudio(previo);
        });
        temporizador = setTimeout(cerrar, segundos * 1000);

        document.body.appendChild(barra);
    }

    /**
     * Show toast notification
     */
    showToast(message, duration = 3500) {
        document.getElementById('app-toast')?.remove();

        const toast = document.createElement('div');
        toast.id = 'app-toast';
        toast.textContent = message;
        toast.style.cssText = [
            'position:fixed',
            'bottom:90px',
            'left:50%',
            'transform:translateX(-50%)',
            'background:#1f2937',
            'color:#fff',
            'padding:0.7rem 1.4rem',
            'border-radius:10px',
            'font-size:0.9rem',
            'font-weight:500',
            'z-index:99999',
            'box-shadow:0 4px 16px rgba(0,0,0,0.35)',
            'opacity:0',
            'transition:opacity 0.2s ease',
            'pointer-events:none',
            'max-width:90vw',
            'text-align:center'
        ].join(';');

        document.body.appendChild(toast);
        requestAnimationFrame(() => { toast.style.opacity = '1'; });

        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 250);
        }, duration);
    }

    /**
     * Attach voice control button
     */
    attachVoiceControls() {
        const btnVoice = document.getElementById('btn-voice-toggle');
        if (btnVoice) {
            btnVoice.addEventListener('click', () => {
                if (this.voiceRecognition) {
                    this.voiceRecognition.toggle();
                }
            });
        }
    }

    /**
     * Initialize Theme System
     */
    initTheme() {
        const btnTheme = document.getElementById('btn-theme-toggle');
        const themeIcon = document.getElementById('theme-icon');

        const savedTheme = localStorage.getItem('theme') || 'light';
        document.documentElement.setAttribute('data-theme', savedTheme);
        this.updateThemeIcon(savedTheme);

        if (btnTheme) {
            btnTheme.addEventListener('click', () => {
                const current = document.documentElement.getAttribute('data-theme');
                const next = current === 'dark' ? 'light' : 'dark';

                document.documentElement.setAttribute('data-theme', next);
                localStorage.setItem('theme', next);
                this.updateThemeIcon(next);
            });
        }
    }

    updateThemeIcon(theme) {
        const themeIcon = document.getElementById('theme-icon');
        if (themeIcon) {
            themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
        }
    }
}

// Export for use in other modules or global scope
if (typeof module !== 'undefined' && module.exports) {
    module.exports = UIController;
} else {
    window.UIController = UIController;
}
