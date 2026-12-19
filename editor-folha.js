// editor-folha.js — Página de edição de uma folha de cânticos
// O cartão de cada cântico é o mesmo da folha (desenharCanticoDaFolha, em folha.js).

import { navigate, sinalPagina } from "./router.js";
import * as folhas from "./folhas.js";
import { preferencias } from "./preferencias.js";
import { renderizarCantico, tonalidade, descreverTom, escaparHtml } from "./parser.js";
import { abrirJanela, criarTransposicao, ajustarTamanhoLetra, ajustarTodasAsLetras, dataPorExtenso } from "./ui.js";
import { Pesquisa } from "./pesquisa.js";
import { estadoFolha, abrirFolhaNoEstado, carregarCantico, desenharCanticoDaFolha, transporEntrada } from "./folha.js";

export async function renderEditorFolha(folhaId) {
	const app = document.getElementById("app");
	if (!app) return;

	app.innerHTML = `
		<header class="header-grid">
			<div class="header-info">
				<button id="btn-voltar" class="btn-transparente btn-voltar">← Voltar</button>
				<div id="folha-titulo-linha">
					<h1 id="folha-titulo"></h1>
					<div class="btn-header btn-normal">
						<button id="btn-editar-folha" title="Editar título">✎</button>
					</div>
				</div>
				<div id="folha-meta"></div>
			</div>

			<div class="btn-header btn-normal">
				<button id="btn-definicoes" title="Definições">⚙</button>
				<button id="btn-apagar-folha" title="Apagar folha" class="btn-apagar">🗑️</button>
				<button id="btn-visualizar-folha" title="Visualizar Folha">👁️</button>
				<nav-comp id="nav-comp" class="oculto"></nav-comp>
			</div>
		</header>

		<main id="folha-conteudo">
			<!-- preenchido pelo editor-folha.js -->
		</main>
	`;

	await initEditorFolha(folhaId);
}

async function initEditorFolha(folhaId) {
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

	const autorizacao = await folhas.autorizarEdicao(folhaCarregada);
	if (sinal.aborted) return;
	if (!autorizacao?.sucesso) {
		alert(autorizacao?.erro || "Não foi possível autenticar esta folha.");
		navigate("/folha", { id: folhaCarregada.id });
		return;
	}

	await abrirFolhaNoEstado(folhaCarregada);
	if (sinal.aborted) return;

	inicializarCabecalhoEditorFolha();
	await renderizarEditorFolha();
	if (sinal.aborted) return;

	document.addEventListener("preferencia-alterada", () => renderizarEditorFolha(), { signal: sinal });

	document.getElementById("btn-voltar").addEventListener("click", () => {
		if (folhaId) navigate("/folha", { id: folhaId });
		else navigate("/");
	});

	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/editor-folha?id=${folhaId}`,
			page_title: document.title,
			folha_id: folhaId,
			folha_titulo: estadoFolha.folha.titulo
		});
	}
}

/** Grava a folha e volta a desenhar */
function gravarEDesenhar() {
	folhas.guardar(estadoFolha.folha);
	renderizarEditorFolha();
}

// -----------------------------------------------------------------------------
// SECÇÃO 1: Desenho da folha (modo edição)
// -----------------------------------------------------------------------------

let _desenhoEditorFolhaAtual = 0;

async function renderizarEditorFolha() {
	const conteudo = document.getElementById("folha-conteudo");
	if (!conteudo || !estadoFolha.folha) return; // a página já não está aberta

	// Se começar outro desenho enquanto este espera pelos cânticos, este desiste
	const desenho = ++_desenhoEditorFolhaAtual;
	const novoConteudo = document.createDocumentFragment();
	const folha = estadoFolha.folha;

	folha.momentos.forEach((momento, i) => novoConteudo.appendChild(desenharMomento(momento, i)));

	for (const secDiv of novoConteudo.querySelectorAll(".folha-momento")) {
		const momento = folha.momentos[Number(secDiv.dataset.index)];
		const btnAdicionar = secDiv.querySelector(".btn-adicionar-cantico");

		for (const entrada of momento.canticos) {
			const canticoData = await carregarCantico(entrada.canticoId);
			if (desenho !== _desenhoEditorFolhaAtual) return;

			const cartao = canticoData
				? desenharCanticoDaFolha(entrada, momento, canticoData, {
					edicao: true,
					referencia: 0, // no editor, "Repor" volta ao tom e ao capo do cântico
					capoReferencia: null,
					aoTranspor: (semitons, capo) => {
						transporEntrada(entrada, semitons, capo, canticoData.capo);
						gravarEDesenhar();
					},
					aoEditar: () => abrirJanelaEditarEntrada(momento.id, entrada.canticoId),
					aoRemover: () => {
						if (!confirm("Remover este cântico da folha?")) return;
						momento.canticos = momento.canticos.filter(c => c.canticoId !== entrada.canticoId);
						gravarEDesenhar();
					}
				})
				: desenharCanticoEmFalta(momento, entrada);
			secDiv.insertBefore(cartao, btnAdicionar);
		}
	}

	const btnAddMomento = document.createElement("button");
	btnAddMomento.id = "btn-adicionar-momento";
	btnAddMomento.textContent = "+ Adicionar momento";
	btnAddMomento.addEventListener("click", adicionarMomento);
	novoConteudo.appendChild(btnAddMomento);

	conteudo.replaceChildren(novoConteudo);
	requestAnimationFrame(ajustarTodasAsLetras);
}

function desenharMomento(momento, idx) {
	const folha = estadoFolha.folha;
	const secDiv = document.createElement("div");
	secDiv.className = "folha-momento";
	secDiv.dataset.index = idx;

	const cabMomento = document.createElement("div");
	cabMomento.className = "folha-momento-cabecalho";
	cabMomento.innerHTML = `
		<h2 class="folha-momento-titulo">${escaparHtml(momento.label)}</h2>
		<div class="btn-main btn-transparente">
			<button class="btn-renomear-momento" title="Renomear">✎</button>
			<button class="btn-mover-momento-cima" title="Mover para cima" ${idx === 0 ? "disabled" : ""}>↑</button>
			<button class="btn-mover-momento-baixo" title="Mover para baixo" ${idx === folha.momentos.length - 1 ? "disabled" : ""}>↓</button>
			<button class="btn-apagar btn-apagar-momento" title="Apagar momento">✕</button>
		</div>
	`;

	cabMomento.querySelector(".btn-renomear-momento").addEventListener("click", () => {
		const novoLabel = prompt("Novo nome do momento:", momento.label);
		if (novoLabel && novoLabel.trim()) {
			momento.label = novoLabel.trim();
			gravarEDesenhar();
		}
	});
	cabMomento.querySelector(".btn-mover-momento-cima").addEventListener("click", () => moverMomento(idx, -1));
	cabMomento.querySelector(".btn-mover-momento-baixo").addEventListener("click", () => moverMomento(idx, +1));
	cabMomento.querySelector(".btn-apagar-momento").addEventListener("click", () => {
		if (!confirm(`Apagar o momento "${momento.label}"?`)) return;
		folha.momentos = folha.momentos.filter(m => m !== momento);
		gravarEDesenhar();
	});
	secDiv.appendChild(cabMomento);

	const btnAdicionar = document.createElement("button");
	btnAdicionar.className = "btn-adicionar-cantico";
	btnAdicionar.textContent = "+ Adicionar cântico";
	btnAdicionar.addEventListener("click", () => abrirJanelaAdicionar(momento.id));
	secDiv.appendChild(btnAdicionar);

	return secDiv;
}

// O cântico já não existe (foi apagado): avisa quem edita e deixa tirá-lo da folha
function desenharCanticoEmFalta(momento, entrada) {
	const emFalta = document.createElement("div");
	emFalta.className = "folha-cantico folha-cantico-removido";
	emFalta.innerHTML = `
		<div class="folha-cantico-cabecalho">
			<div class="folha-cantico-info">
				<span class="folha-cantico-titulo">Cântico removido</span>
				<span class="folha-cantico-notas">Este cântico já não existe no cancioneiro e não aparece na folha.</span>
			</div>
			<div class="btn-main btn-normal">
				<button type="button" class="btn-apagar btn-remover-em-falta" title="Tirar da folha">✕</button>
			</div>
		</div>
	`;
	emFalta.querySelector(".btn-remover-em-falta").addEventListener("click", () => {
		momento.canticos = momento.canticos.filter(c => c.canticoId !== entrada.canticoId);
		gravarEDesenhar();
	});
	return emFalta;
}

function moverMomento(idx, direcao) {
	const momentos = estadoFolha.folha.momentos;
	const alvo = idx + direcao;
	if (alvo < 0 || alvo >= momentos.length) return;
	[momentos[idx], momentos[alvo]] = [momentos[alvo], momentos[idx]];
	gravarEDesenhar();
}

function adicionarMomento() {
	const label = prompt("Nome do novo momento:");
	if (!label || !label.trim()) return;
	const novoId = label.trim().toLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^a-z0-9-]/g, "");
	estadoFolha.folha.momentos.push({
		id: novoId + "-" + Date.now().toString(36),
		label: label.trim(),
		canticos: []
	});
	gravarEDesenhar();
}

// -----------------------------------------------------------------------------
// SECÇÃO 2: Janela de edição de uma entrada (secções + notas)
// -----------------------------------------------------------------------------

async function abrirJanelaEditarEntrada(momentoId, canticoId) {
	const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
	const entrada = momento?.canticos.find(c => c.canticoId === canticoId);
	if (!entrada) return;

	const canticoData = await carregarCantico(canticoId);
	if (!canticoData) return;
	const { meta, dados } = canticoData;

	const html = `
		<div class="form-grupo">
			<label>Secções a incluir</label>
			<div id="modal-seccoes">
				${dados.sections.map(s => `
					<label class="modal-seccao-item">
						<input type="checkbox" value="${escaparHtml(s.label)}"
							${!entrada.seccoes || entrada.seccoes.includes(s.label) ? "checked" : ""}>
						${escaparHtml(s.label || "(sem etiqueta)")}
					</label>
				`).join("")}
			</div>
		</div>

		<div class="form-grupo">
			<label>Notas</label>
			<input type="text" id="modal-notas" value="${escaparHtml(entrada.notas)}"
				placeholder="Ex: Repetir refrão no final">
		</div>
	`;

	abrirJanela({
		titulo: dados.meta.title || meta.titulo,
		id: "janela-editar-entrada",
		conteudo: html,
		botoes: [
			{ texto: "Cancelar", classe: "btn-secundario", acao: (janela) => janela.fechar() },
			{
				texto: "Guardar", classe: "btn-primario", id: "btn-guardar-entrada",
				acao: (janela) => {
					const checkboxes = [...janela.corpo.querySelectorAll("#modal-seccoes input[type=checkbox]")];
					const todasChecked = checkboxes.every(cb => cb.checked);
					entrada.seccoes = todasChecked ? null : checkboxes.filter(cb => cb.checked).map(cb => cb.value);
					entrada.notas = janela.corpo.querySelector("#modal-notas").value.trim();
					janela.fechar();
					gravarEDesenhar();
				}
			}
		]
	});
}

// -----------------------------------------------------------------------------
// SECÇÃO 3: Adicionar cântico (pesquisa e pré-visualização)
// -----------------------------------------------------------------------------

function abrirJanelaAdicionar(momentoId) {
	const contentor = document.createElement("div");
	contentor.className = "ui-pesquisa";
	const janela = abrirJanela({ titulo: "Adicionar cântico", id: "janela-adicionar-cantico", conteudo: contentor });

	const pesquisa = new Pesquisa(contentor, estadoFolha.indice, (cantico) => {
		abrirJanelaPreview(cantico.id, momentoId, janela);
	});
	pesquisa.input.focus();
}

async function abrirJanelaPreview(canticoId, momentoId, janelaAdicionar) {
	const canticoData = await carregarCantico(canticoId);
	if (!canticoData) return;

	const { meta, dados } = canticoData;
	const desenho = preferencias.opcoesDesenho();
	const tomOriginal = dados.meta.key || meta.tom;
	const capoOriginal = canticoData.capo || 0;
	const tomCantico = descreverTom(tonalidade({ tom: tomOriginal, capoOriginal }), desenho.notacao);
	let semitonsPreview = 0;
	let capoPreview = capoOriginal;

	const conteudo = document.createElement("div");
	conteudo.innerHTML = `
		<div id="overlay-preview-meta">${escaparHtml([meta.autor, tomCantico ? `Tom: ${tomCantico}` : ""].filter(Boolean).join(" · "))}</div>
		<div id="overlay-preview-letra" class="cantico-letra"></div>
	`;
	const letra = conteudo.querySelector("#overlay-preview-letra");
	const desenharLetra = () => {
		const t = tonalidade({ tom: tomOriginal, capoOriginal, semitons: semitonsPreview, capo: capoPreview });
		letra.innerHTML = renderizarCantico(dados, t.desvio, null, { ...desenho, tom: tomOriginal });
		requestAnimationFrame(() => ajustarTamanhoLetra(letra));
	};

	// A transposição vai no cabeçalho da janela (o .btn-normal dá o estilo dos botões)
	let botoesCabecalho = null;
	if (desenho.mostrarAcordes) {
		const transp = criarTransposicao({ tom: tomOriginal, capoOriginal, semitons: 0, capo: null, referencia: 0, notacao: desenho.notacao });
		transp.addEventListener("transposicao", (e) => {
			semitonsPreview = e.detail.semitons;
			capoPreview = e.detail.capo;
			desenharLetra();
		});
		botoesCabecalho = document.createElement("div");
		botoesCabecalho.className = "btn-main btn-normal";
		botoesCabecalho.appendChild(transp);
	}

	abrirJanela({
		titulo: dados.meta.title || meta.titulo,
		id: "janela-preview-cantico",
		larga: true,
		conteudo,
		extraCabecalho: botoesCabecalho,
		botoes: [
			{ texto: "← Voltar", classe: "btn-secundario", acao: (janela) => janela.fechar() },
			{
				texto: "Adicionar", classe: "btn-primario", id: "btn-adicionar-do-preview",
				acao: (janela) => {
					const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
					if (momento && !momento.canticos.some(c => c.canticoId === canticoId)) {
						const entrada = {
							canticoId,
							seccoes: null,
							tom: semitonsPreview !== 0 ? semitonsPreview : null,
							notas: ""
						};
						if (capoPreview !== capoOriginal) entrada.capo = capoPreview;
						momento.canticos.push(entrada);
						gravarEDesenhar();
					}
					janela.fechar();
					janelaAdicionar?.fechar();
				}
			}
		]
	});
	desenharLetra();
}

// -----------------------------------------------------------------------------
// SECÇÃO 4: Cabeçalho (edição completa)
// -----------------------------------------------------------------------------

function inicializarCabecalhoEditorFolha() {
	const folha = estadoFolha.folha;
	const tituloEl = document.getElementById("folha-titulo");

	tituloEl.textContent = folha.titulo;
	document.title = folha.titulo;
	document.getElementById("folha-meta").textContent =
		[dataPorExtenso(folha.data), folha.notas].filter(Boolean).join(" · ");

	// Editar título
	document.getElementById("btn-editar-folha").addEventListener("click", async () => {
		const novoTitulo = prompt("Novo título:", folha.titulo);
		if (novoTitulo && novoTitulo.trim()) {
			estadoFolha.folha.titulo = novoTitulo.trim();
			await folhas.guardar(estadoFolha.folha);
			tituloEl.textContent = novoTitulo.trim();
			document.title = novoTitulo.trim();
		}
	});

	// Apagar folha
	document.getElementById("btn-apagar-folha").addEventListener("click", async () => {
		if (!confirm(folhas.avisoApagar(estadoFolha.folha))) return;
		const resultado = await folhas.apagar(estadoFolha.folha);
		if (!resultado.sucesso) {
			alert("Não foi possível apagar a folha: " + (resultado.erro || "erro desconhecido"));
			return;
		}
		navigate("/");
	});

	// Visualizar folha (modo leitura)
	document.getElementById("btn-visualizar-folha").addEventListener("click", () => {
		navigate("/folha", { id: folha.id });
	});
}
