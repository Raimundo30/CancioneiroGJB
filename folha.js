// folha.js — Página de uma folha de cânticos (modo apresentação)
// Também tem o que a folha e o editor da folha partilham: o estado da folha aberta,
// os cânticos lidos (cache) e o cartão de cada cântico (desenharCanticoDaFolha).

import { navigate, sinalPagina } from "./router.js";
import { dbApi } from "./db-init.js";
import * as folhas from "./folhas.js";
import { preferencias, visibilidade } from "./preferencias.js";
import { parseChordPro, renderizarCantico, lerCapo, tonalidade, descreverTom, escaparHtml } from "./parser.js";
import { abrirJanela, criarTransposicao, ajustarTodasAsLetras, dataPorExtenso, urlQRCode } from "./ui.js";
import { abrirOverlayExportacao } from "./exportador.js";

// =============================================================================
// SECÇÃO 1: Estado da folha aberta (usado pela folha, pelo editor, pelo painel e pela exportação)
// =============================================================================

export const estadoFolha = {
	folha: null,
	indice: [],
	canticosCache: {},
	momentoAtivo: 0,
	ocultarLocal: null,	// menu "Mostrar": escolha deste dispositivo para a folha aberta (null = predefinição da folha)
	tonsDaFolha: {},	// tons definidos no editor da folha (para o "Repor" da transposição)
	caposDaFolha: {}	// capos definidos no editor da folha (null = o capo do cântico)
};

/** Prepara o estado para uma folha que se acabou de abrir */
export async function abrirFolhaNoEstado(folha) {
	estadoFolha.folha = folha;
	estadoFolha.momentoAtivo = 0;
	// Os cânticos são lidos de novo ao abrir uma folha (podem ter sido editados entretanto)
	estadoFolha.canticosCache = {};
	estadoFolha.indice = await dbApi.carregarIndice();
}

/** Um cântico da folha: { meta (do índice), dados (ChordPro lido), capo (do cântico) }, ou null se já não existir */
export async function carregarCantico(canticoId) {
	if (estadoFolha.canticosCache[canticoId]) return estadoFolha.canticosCache[canticoId];

	const meta = estadoFolha.indice.find(c => c.id === canticoId);
	if (!meta) return null;

	const docData = await dbApi.carregarCantico(canticoId);
	if (!docData) return null;

	const dados = parseChordPro(docData.conteudoChordPro);
	estadoFolha.canticosCache[canticoId] = { meta, dados, capo: lerCapo(dados.meta.capo || docData.capo) };
	return estadoFolha.canticosCache[canticoId];
}

export function obterEntrada(momentoId, canticoId) {
	const momento = estadoFolha.folha?.momentos.find(m => m.id === momentoId);
	return momento?.canticos.find(c => c.canticoId === canticoId) || null;
}

// =============================================================================
// SECÇÃO 2: O cartão de um cântico numa folha (folha e editor da folha)
// =============================================================================

/**
 * Desenha um cântico de uma folha.
 * @param {object} entrada - { canticoId, seccoes, tom, capo, notas } da folha
 *   tom: semitons do tom que soa; capo: capo escolhido (sem ele, o do cântico)
 * @param {object} momento - o momento onde está
 * @param {object} canticoData - de carregarCantico()
 * @param {object} opcoes
 *   edicao: true no editor (botões editar/remover; sem autor nem categorias)
 *   referencia, capoReferencia: para onde o "Repor" volta (semitons; capo, null = o do cântico)
 *   aoTranspor(semitons, capo), aoEditar(), aoRemover()
 */
export function desenharCanticoDaFolha(entrada, momento, canticoData, opcoes = {}) {
	const { edicao = false, referencia = 0, capoReferencia = null, aoTranspor = null, aoEditar = null, aoRemover = null } = opcoes;
	const desenho = preferencias.opcoesDesenho();
	const { meta, dados } = canticoData;
	const capoOriginal = canticoData.capo || 0;
	const semitons = entrada.tom || 0;
	const capo = capoDaEntrada(entrada);
	const tomOriginal = dados.meta.key || meta.tom;
	const t = tonalidade({ tom: tomOriginal, capoOriginal, semitons, capo });
	const tomCantico = descreverTom(tonalidade({ tom: tomOriginal, capoOriginal }), desenho.notacao);
	const autor = dados.meta.author || meta.autor;
	const categorias = Array.isArray(meta.categorias) ? meta.categorias : [];

	const div = document.createElement("div");
	div.className = "folha-cantico cantico-conteudo";
	div.dataset.canticoId = entrada.canticoId;
	div.dataset.momentoId = momento.id;
	div.innerHTML = `
		<div class="folha-cantico-cabecalho">
			<div class="folha-cantico-info">
				<span class="folha-cantico-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</span>
				${!edicao && autor ? `<span class="folha-cantico-autor">${escaparHtml(autor)}</span>` : ""}
				${tomCantico ? `<span class="folha-cantico-tom">Tom: ${escaparHtml(tomCantico)}</span>` : ""}
				${!edicao && categorias.length ? `<span class="folha-cantico-categorias">${escaparHtml(categorias.join(" · "))}</span>` : ""}
				${entrada.notas ? `<span class="folha-cantico-notas">${escaparHtml(entrada.notas)}</span>` : ""}
			</div>
			<div class="btn-main btn-normal"></div>
		</div>
		<div class="cantico-letra">${renderizarCantico(dados, t.desvio, entrada.seccoes, { ...desenho, tom: tomOriginal })}</div>
	`;

	const botoes = div.querySelector(".btn-main");
	if (desenho.mostrarAcordes) {
		const transp = criarTransposicao({
			tom: tomOriginal, capoOriginal, semitons, capo, referencia, capoReferencia, notacao: desenho.notacao
		});
		transp.addEventListener("transposicao", (e) => aoTranspor?.(e.detail.semitons, e.detail.capo));
		botoes.appendChild(transp);
	}

	const abrir = botao("btn-abre-cantico", "Abrir cântico", "↗");
	abrir.addEventListener("click", () => {
		window.open(`#/cantico?id=${encodeURIComponent(entrada.canticoId)}`, "_blank");
	});
	botoes.appendChild(abrir);

	if (edicao) {
		const editar = botao("btn-editar-entrada", "Editar", "✎");
		editar.addEventListener("click", () => aoEditar?.());
		const remover = botao("btn-apagar btn-remover-entrada", "Remover", "✕");
		remover.addEventListener("click", () => aoRemover?.());
		botoes.append(editar, remover);
	}
	return div;
}

// Capo escolhido numa entrada da folha (null = o capo do cântico)
export function capoDaEntrada(entrada) {
	const n = entrada?.capo;
	return Number.isInteger(n) && n >= 0 && n < 12 ? n : null;
}

/** Muda o tom e o capo de uma entrada; o capo igual ao do cântico não se grava */
export function transporEntrada(entrada, semitons, capo, capoOriginal = 0) {
	entrada.tom = semitons;
	if (capo === undefined || capo === null || capo === capoOriginal) delete entrada.capo;
	else entrada.capo = capo;
}

function botao(classe, titulo, texto) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = classe;
	b.title = titulo;
	b.textContent = texto;
	return b;
}

// =============================================================================
// SECÇÃO 3: Página
// =============================================================================

export async function renderFolha(folhaId) {
	const app = document.getElementById("app");
	if (!app) return;

	app.innerHTML = `
		<header class="header-grid">
		<div class="header-info">
			<button id="btn-voltar" class="btn-transparente btn-voltar">← Voltar</button>
			<div id="folha-titulo-linha">
			<h1 id="folha-titulo"></h1>
			</div>
			<div id="folha-meta"></div>
		</div>

		<div class="btn-header btn-normal">
			<button id="btn-definicoes" title="Definições">⚙</button>
			<button id="btn-exportar-folha" title="Exportar folha">⤓</button>
			<button id="btn-partilhar-folha" title="Partilhar folha">➦</button>
			<button id="btn-editar-folha" title="Editar folha">✎</button>
			<nav-comp id="nav-comp" class="VerPaginas oculto"></nav-comp>
		</div>
		</header>

		<main id="folha-conteudo"></main>
	`;

	await initFolha(folhaId);
}

async function initFolha(folhaId) {
	const sinal = sinalPagina();

	let folhaCarregada = null;
	try {
		folhaCarregada = await folhas.obter(folhaId);
	} catch (erro) {
		console.error("Erro ao carregar a folha:", erro);
	}
	if (sinal.aborted) return; // já se mudou de página

	if (!folhaCarregada) {
		document.getElementById("folha-titulo").textContent = "Folha não encontrada ou link inválido.";
		return;
	}

	folhas.registarAbertura(folhaCarregada);

	// Tons definidos no editor da folha: é para eles que o "Repor" da transposição volta
	guardarTonsDaFolha(folhaCarregada);

	// Preferências deste dispositivo para esta folha (transposições, ver por página, o que se vê)
	aplicarPrefsLocais(folhaCarregada, folhas.lerPreferencias(folhaCarregada.id));

	await abrirFolhaNoEstado(folhaCarregada);
	if (sinal.aborted) return;

	inicializarCabecalhoFolha();
	aplicarVisibilidadeFolha();
	await renderizarFolha();
	if (sinal.aborted) return;

	document.addEventListener("preferencia-alterada", () => renderizarFolha(), { signal: sinal });

	document.getElementById("btn-voltar").addEventListener("click", () => navigate("/"));

	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/folha?id=${folhaId}`,
			page_title: document.title,
			folha_id: folhaId,
			folha_titulo: estadoFolha.folha.titulo
		});
	}
}

// =============================================================================
// SECÇÃO 4: Preferências deste dispositivo e menu "Mostrar"
// =============================================================================

// Tom definido no editor da folha (0 = tom original do cântico)
function chaveTom(momentoId, canticoId) {
	return `${momentoId}|${canticoId}`;
}

function guardarTonsDaFolha(folha) {
	estadoFolha.tonsDaFolha = {};
	estadoFolha.caposDaFolha = {};
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(entrada => {
			estadoFolha.tonsDaFolha[chaveTom(momento.id, entrada.canticoId)] = entrada.tom || 0;
			estadoFolha.caposDaFolha[chaveTom(momento.id, entrada.canticoId)] = capoDaEntrada(entrada);
		});
	});
}

function tomDaFolha(momentoId, canticoId) {
	return estadoFolha.tonsDaFolha?.[chaveTom(momentoId, canticoId)] || 0;
}

function capoDaFolha(momentoId, canticoId) {
	return estadoFolha.caposDaFolha?.[chaveTom(momentoId, canticoId)] ?? null;
}

/** Grava as preferências deste dispositivo para a folha aberta */
export function guardarPrefsLocais(folha) {
	const prefs = {
		verPaginas: folha.verPaginas || false,
		transposicoes: {},
		capos: {}
	};

	// Só se guardam o tom e o capo quando são diferentes do que o editor da folha definiu
	// (no capo, null = o capo do cântico)
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(cantico => {
			if ((cantico.tom || 0) !== tomDaFolha(momento.id, cantico.canticoId)) {
				prefs.transposicoes[cantico.canticoId] = cantico.tom || 0;
			}
			if (capoDaEntrada(cantico) !== capoDaFolha(momento.id, cantico.canticoId)) {
				prefs.capos[cantico.canticoId] = capoDaEntrada(cantico);
			}
		});
	});

	// O que este dispositivo escolheu ver nesta folha (sem escolha: usa a predefinição da folha)
	if (Array.isArray(estadoFolha.ocultarLocal)) {
		prefs.ocultar = estadoFolha.ocultarLocal;
	}

	folhas.gravarPreferencias(folha.id, prefs);
}

function aplicarPrefsLocais(folha, prefs) {
	if (prefs.verPaginas !== undefined) {
		folha.verPaginas = prefs.verPaginas;
	}
	estadoFolha.ocultarLocal = visibilidade.normalizar(prefs.ocultar, "folha");

	if (prefs.transposicoes) {
		folha.momentos.forEach(momento => {
			momento.canticos.forEach(cantico => {
				if (prefs.transposicoes[cantico.canticoId] !== undefined) {
					cantico.tom = prefs.transposicoes[cantico.canticoId];
				}
			});
		});
	}

	if (prefs.capos) {
		folha.momentos.forEach(momento => {
			momento.canticos.forEach(cantico => {
				if (!(cantico.canticoId in prefs.capos)) return;
				const capo = prefs.capos[cantico.canticoId];
				if (capo === null) delete cantico.capo;
				else cantico.capo = capo;
			});
		});
	}
}

// O que a folha esconde por omissão (definido no editor da folha, igual para todos)
export function predefinicaoOcultarFolha(folha) {
	return visibilidade.normalizar(folha?.ocultar, "folha")
		?? [...visibilidade.OCULTAS_FOLHA_POR_OMISSAO];
}

// O que está escondido agora neste dispositivo
export function ocultarAtualFolha() {
	return estadoFolha.ocultarLocal ?? predefinicaoOcultarFolha(estadoFolha.folha);
}

// lista = escolha deste dispositivo; null = voltar à predefinição da folha ("Repor")
export function definirOcultarFolha(lista) {
	estadoFolha.ocultarLocal = lista === null ? null : visibilidade.normalizar(lista, "folha");
	guardarPrefsLocais(estadoFolha.folha);
	aplicarVisibilidadeFolha();
}

function aplicarVisibilidadeFolha() {
	visibilidade.aplicar(ocultarAtualFolha());
}

// =============================================================================
// SECÇÃO 5: Desenho da folha (modo apresentação)
// =============================================================================

let _desenhoFolhaAtual = 0;

async function renderizarFolha() {
	const conteudo = document.getElementById("folha-conteudo");
	if (!conteudo || !estadoFolha.folha) return; // a página já não está aberta

	// Se começar outro desenho enquanto este espera pelos cânticos, este desiste
	const desenho = ++_desenhoFolhaAtual;
	const novoConteudo = document.createDocumentFragment();

	const folha = estadoFolha.folha;
	const verPaginas = folha.verPaginas === true;
	const momentosFiltrados = folha.momentos.filter(m => m.canticos.length > 0);

	for (let i = 0; i < momentosFiltrados.length; i++) {
		const momento = momentosFiltrados[i];
		const secDiv = document.createElement("div");
		secDiv.className = "folha-momento";
		if (verPaginas && i !== estadoFolha.momentoAtivo) secDiv.classList.add("oculto");
		secDiv.dataset.index = i;

		const cabMomento = document.createElement("div");
		cabMomento.className = "folha-momento-cabecalho";
		cabMomento.innerHTML = `<h2 class="folha-momento-titulo">${escaparHtml(momento.label)}</h2>`;
		secDiv.appendChild(cabMomento);

		for (const entrada of momento.canticos) {
			const canticoData = await carregarCantico(entrada.canticoId);
			if (desenho !== _desenhoFolhaAtual) return;
			if (!canticoData) continue;

			secDiv.appendChild(desenharCanticoDaFolha(entrada, momento, canticoData, {
				referencia: tomDaFolha(momento.id, entrada.canticoId),
				capoReferencia: capoDaFolha(momento.id, entrada.canticoId),
				aoTranspor: (semitons, capo) => {
					transporEntrada(entrada, semitons, capo, canticoData.capo);
					guardarPrefsLocais(estadoFolha.folha);
					renderizarFolha();
				}
			}));
		}

		novoConteudo.appendChild(secDiv);
	}

	conteudo.replaceChildren(novoConteudo);
	requestAnimationFrame(ajustarTodasAsLetras);

	atualizarNavegacao(momentosFiltrados);
}

// Navegação entre momentos (modo "Ver por página")
function atualizarNavegacao(momentosFiltrados) {
	const navComp = document.getElementById("nav-comp");
	const btnIndice = navComp?.querySelector("#btn-indice");
	if (!navComp || !btnIndice) return;

	const verPaginas = estadoFolha.folha.verPaginas === true && momentosFiltrados.length > 1;
	navComp.classList.toggle("oculto", !verPaginas);
	if (!verPaginas) return;

	const btnAnterior = navComp.querySelector("#btn-anterior");
	const btnSeguinte = navComp.querySelector("#btn-seguinte");
	btnAnterior.disabled = estadoFolha.momentoAtivo <= 0;
	btnAnterior.onclick = () => {
		if (estadoFolha.momentoAtivo > 0) {
			estadoFolha.momentoAtivo--;
			renderizarFolha();
		}
	};
	btnSeguinte.disabled = estadoFolha.momentoAtivo >= momentosFiltrados.length - 1;
	btnSeguinte.onclick = () => {
		if (estadoFolha.momentoAtivo < momentosFiltrados.length - 1) {
			estadoFolha.momentoAtivo++;
			renderizarFolha();
		}
	};

	let navDropdown = document.getElementById("folha-nav-dropdown");
	if (!navDropdown) {
		navDropdown = document.createElement("ul");
		navDropdown.id = "folha-nav-dropdown";
		navDropdown.className = "dropdown oculto";
		navComp.appendChild(navDropdown);

		btnIndice.addEventListener("click", () => navDropdown.classList.toggle("oculto"));
		document.addEventListener("click", (e) => {
			if (!navDropdown.contains(e.target) && e.target !== btnIndice) {
				navDropdown.classList.add("oculto");
			}
		}, { signal: sinalPagina() });
	}

	navDropdown.innerHTML = "";
	momentosFiltrados.forEach((m, i) => {
		const li = document.createElement("li");
		li.textContent = m.label;
		if (i === estadoFolha.momentoAtivo) li.classList.add("ativo");
		li.addEventListener("click", () => {
			estadoFolha.momentoAtivo = i;
			navDropdown.classList.add("oculto");
			renderizarFolha();
		});
		navDropdown.appendChild(li);
	});
}

// =============================================================================
// SECÇÃO 6: Editar e partilhar
// =============================================================================

async function abrirEditor() {
	const folha = estadoFolha.folha;
	const resultado = await folhas.autorizarEdicao(folha);
	if (resultado.sucesso) {
		navigate("/editor-folha", { id: folha.id });
	} else {
		alert(resultado.erro || "Não foi possível autenticar.");
	}
}

let _janelaPartilha = null;

function abrirJanelaPartilha() {
	const folha = estadoFolha.folha;
	const codigoGuardado = folhas.codigos.guardado(folha);
	const admin = dbApi.isAdminAuthenticated();
	const privada = !folhas.temCodigo(folha);
	const podeMudarTipo = privada || Boolean(codigoGuardado) || admin;

	const opcaoTipo = (tipo, nome, descricao) => `
		<div class="opcao-partilha ${folha.tipo === tipo ? "opcao-selecionada" : ""}">
			<div class="opcao-info">
				<h3>${nome}</h3>
				<p>${descricao}</p>
			</div>
			<button class="btn-opcao-partilha" data-tipo="${tipo}" ${folha.tipo === tipo ? "disabled" : ""}>
				${folha.tipo === tipo ? "Tipo atual" : `Tornar ${nome.toLowerCase()}`}
			</button>
		</div>`;

	const html = `
		<div class="painel-corpo">
			${podeMudarTipo ? `
				${opcaoTipo("privada", "Privada", "Apenas você pode aceder")}
				${opcaoTipo("partilhada", "Partilhada", "Qualquer pessoa com link pode aceder e editar")}
				${opcaoTipo("publica", "Pública", "Qualquer pessoa pode ver (leitura apenas)")}
			` : ""}

			${!privada ? `
				<div class="secao-compartilhamento">
					<h3>Partilhar esta folha</h3>
					<div class="grupo-link">
						<label>Link:</label>
						<div class="link-container">
							<input type="text" id="inp-link-partilha" readonly value="${escaparHtml(folhas.linkPartilha(folha.id))}">
							<button id="btn-copiar-link" class="btn-secundario">Copiar</button>
						</div>
					</div>
					<div class="grupo-qrcode">
						<label>QR Code:</label>
						<div id="container-qrcode"><img class="qrcode-imagem" alt="QR Code" src="${escaparHtml(urlQRCode(folhas.linkPartilha(folha.id)))}"></div>
					</div>
				</div>

				${codigoGuardado || admin ? `
					<div class="secao-codigo">
						<h3>Código de edição</h3>
						${codigoGuardado ? `
							<div class="grupo-codigo-edicao">
								<div class="codigo-container">
									<input type="text" id="inp-codigo-edicao" readonly value="${escaparHtml(codigoGuardado)}">
									<button id="btn-copiar-codigo" class="btn-secundario">Copiar</button>
								</div>
								<button id="btn-esquecer-codigo" class="btn-secundario">Esquecer código neste dispositivo</button>
							</div>
						` : ""}
						<div class="editar-codigo">
							<p>Se quiser alterar o código de edição, clique no botão abaixo. Isto invalidará o código antigo.</p>
							<button id="btn-alterar-codigo" class="btn-primario">Alterar código${!codigoGuardado && admin ? " (Admin)" : ""}</button>
						</div>
					</div>
				` : ""}

				<div class="secao-copiar">
					<h3>Guardar nesta App</h3>
					<p>Cria uma cópia privada desta folha no seu dispositivo</p>
					<button id="btn-copiar-folha-privada" class="btn-primario">⬇ Guardar cópia</button>
				</div>
			` : ""}
		</div>
	`;

	if (_janelaPartilha?.aberta) _janelaPartilha.fechar();
	const janela = abrirJanela({ titulo: "Partilhar folha", conteudo: html, id: "janela-partilha" });
	_janelaPartilha = janela;
	const corpo = janela.corpo;
	const reabrir = () => { janela.fechar(); abrirJanelaPartilha(); };

	corpo.querySelectorAll(".btn-opcao-partilha:not([disabled])").forEach(btn => {
		btn.addEventListener("click", async () => {
			await alterarTipoFolha(btn.dataset.tipo);
			reabrir();
		});
	});

	const copiar = (idInput, mensagem) => async () => {
		const input = corpo.querySelector(idInput);
		try {
			await navigator.clipboard.writeText(input.value);
		} catch {
			input.select();
			document.execCommand("copy");
		}
		alert(mensagem);
	};
	corpo.querySelector("#btn-copiar-link")?.addEventListener("click", copiar("#inp-link-partilha", "Link copiado!"));
	corpo.querySelector("#btn-copiar-codigo")?.addEventListener("click", copiar("#inp-codigo-edicao", "Código copiado!"));

	corpo.querySelector("#btn-esquecer-codigo")?.addEventListener("click", () => {
		if (!confirm("Esquecer o código desta folha neste dispositivo? Vai ter de o introduzir de novo para editar.")) return;
		folhas.codigos.esquecer(folha);
		reabrir();
	});

	corpo.querySelector("#btn-alterar-codigo")?.addEventListener("click", async () => {
		const novoCodigo = folhas.codigos.pedirNovo("Novo código de edição");
		if (novoCodigo === null) return;
		const resultado = await folhas.codigos.alterar(folha, novoCodigo);
		if (resultado.sucesso) {
			alert(`Código alterado.\nNovo código: ${resultado.codigo}`);
			reabrir();
		} else {
			alert("Não foi possível alterar o código: " + (resultado.erro || "erro desconhecido"));
		}
	});

	corpo.querySelector("#btn-copiar-folha-privada")?.addEventListener("click", () => {
		const copia = folhas.copiarParaPrivada(estadoFolha.folha);
		if (!copia) return;
		janela.fechar();
		alert("Cópia guardada com sucesso!");
		navigate("/editor-folha", { id: copia.id });
	});
}

async function alterarTipoFolha(novoTipo) {
	const folha = estadoFolha.folha;
	if (folha.tipo === novoTipo) return;

	const resultado = await folhas.mudarTipo(folha, novoTipo);
	if (!resultado.sucesso) {
		alert("Erro ao alterar tipo: " + (resultado.erro || "Desconhecido"));
		return;
	}

	// Mantém as preferências locais (verPaginas, transposições) na folha no novo tipo
	const novaFolha = resultado.folha || { ...folha, tipo: novoTipo };
	aplicarPrefsLocais(novaFolha, folhas.lerPreferencias(novaFolha.id));
	estadoFolha.folha = novaFolha;

	alert("Tipo de folha alterado com sucesso!");
}

// =============================================================================
// SECÇÃO 7: Cabeçalho
// =============================================================================

function inicializarCabecalhoFolha() {
	const folha = estadoFolha.folha;

	document.getElementById("folha-titulo").textContent = folha.titulo;
	document.title = folha.titulo;
	document.getElementById("folha-meta").textContent =
		[dataPorExtenso(folha.data), folha.notas].filter(Boolean).join(" · ");

	document.getElementById("btn-editar-folha")?.addEventListener("click", abrirEditor);
	document.getElementById("btn-partilhar-folha")?.addEventListener("click", abrirJanelaPartilha);
	document.getElementById("btn-exportar-folha")?.addEventListener("click", abrirOverlayExportacao);
}
