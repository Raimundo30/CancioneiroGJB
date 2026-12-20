// ui.js — Peças de ecrã partilhadas por todas as páginas
//   1. Camadas: o "voltar" do telemóvel e o Esc fecham primeiro o que está aberto
//   2. Painéis, janelas e menu (criarCaixa / abrirJanela / abrirPainel / abrirMenu)
//   3. Janelas de aviso, confirmação e texto (em vez de alert / confirm / prompt)
//   4. Componentes <nav-comp> e <transp-comp> (editores)
//   5. Balão de tom e capo (páginas de leitura)
//   6. Gestos: deslizar e setas do teclado
//   7. Tamanho da letra dos cânticos (automático, A− A+ e zoom de dois dedos)
//   8. Menu ⋮ da página, estados (a carregar, sem rede…) e pequenas ajudas

import { converterAcorde, lerCapo, lerAcorde, tonalidade, escaparHtml } from "./parser.js";
import { preferencias } from "./preferencias.js";

// =============================================================================
// 1. CAMADAS
// Cada coisa que se abre por cima da página (painel, janela, menu, índice, balão) é uma camada.
// Ao abrir, junta-se uma entrada ao histórico (o mesmo endereço): o "voltar" do telemóvel
// ou do browser fecha a camada de cima em vez de sair da página.
// Ao fechar pela app (✕, Esc, tocar fora), a entrada sai do histórico (history.back).
//
//   const libertar = abrirCamada(fechar)   → fechar(): a função que fecha (idempotente)
//   libertar()                              → chamar dentro de fechar(); devolve uma promessa
//                                             que se cumpre quando o histórico já está certo
// =============================================================================

const camadas = []; // de baixo para cima
let popsAIgnorar = 0;
let esperaHistoria = Promise.resolve();
let cumprirEspera = null;

function recuarHistoria(n) {
	if (n <= 0) return;
	popsAIgnorar++;
	if (!cumprirEspera) esperaHistoria = new Promise(r => { cumprirEspera = r; });
	history.go(-n);
}

export function abrirCamada(fechar) {
	const camada = { fechar, aberta: true, comHistoria: false };
	camadas.push(camada);
	try {
		history.pushState({ camada: true }, "");
		camada.comHistoria = true;
	} catch { /* sem histórico (raro): o voltar sai da página, como antes */ }

	return function libertar() {
		if (camada.aberta) {
			camada.aberta = false;
			const i = camadas.indexOf(camada);
			if (i !== -1) camadas.splice(i, 1);
			if (camada.comHistoria) recuarHistoria(1);
		}
		return esperaHistoria;
	};
}

/** Há alguma coisa aberta por cima da página? */
export function haCamadas() {
	return camadas.length > 0;
}

/** Promessa que se cumpre quando o histórico já não tem entradas de camadas a sair */
export function esperarHistoria() {
	return esperaHistoria;
}

/**
 * Fecha todas as camadas e tira as entradas delas do histórico (antes de mudar de página).
 * Devolve uma promessa: o router só muda o endereço depois, senão o "recuar" levava a página nova.
 */
export function fecharCamadas() {
	const abertas = camadas.splice(0);
	recuarHistoria(abertas.filter(c => c.comHistoria).length);
	abertas.reverse().forEach(c => { c.aberta = false; c.fechar(); });
	return esperaHistoria;
}

window.addEventListener("popstate", () => {
	if (popsAIgnorar > 0) {
		popsAIgnorar--;
		if (popsAIgnorar === 0 && cumprirEspera) {
			cumprirEspera();
			cumprirEspera = null;
		}
		return;
	}
	// "Voltar": a entrada já saiu do histórico; fecha a camada de cima
	const camada = camadas.pop();
	if (camada) {
		camada.aberta = false;
		camada.fechar();
	}
});

document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && camadas.length) {
		e.preventDefault();
		camadas[camadas.length - 1].fechar();
	}
});

// Mudou de página sem passar pelo router.navigate (ex.: "voltar" para outra página):
// as camadas fecham, e as entradas delas ficam no histórico (já não estão por cima)
document.addEventListener("pagina-alterada", () => {
	camadas.splice(0).reverse().forEach(c => {
		c.aberta = false;
		c.comHistoria = false;
		c.fechar();
	});
});

// =============================================================================
// 2. PAINÉIS, JANELAS E MENU
// Todos têm a mesma estrutura e o mesmo comportamento:
//   cabeçalho com título e ✕, corpo com scroll, rodapé opcional com botões;
//   fecham com ✕, com Esc, com "voltar" e ao tocar fora; ao mudar de página fecham sozinhos.
//
//   const caixa = abrirJanela({ titulo, conteudo, botoes, aoFechar })
//   caixa.corpo       → elemento do corpo (para pôr ou trocar o conteúdo)
//   caixa.fechar()    → fecha (e tira da página, salvo se foi criada com manter: true)
// =============================================================================

let contadorCaixas = 0;

/**
 * Cria um painel, janela ou menu, ainda fechado.
 * @param {object} opcoes
 * @param {string} opcoes.titulo
 * @param {Node|string} [opcoes.conteudo] - elemento ou HTML (já escapado!)
 * @param {Array<{texto:string, classe?:string, acao:Function, id?:string}>} [opcoes.botoes] - rodapé
 * @param {boolean} [opcoes.lateral] - painel à direita (em vez de janela ao centro)
 * @param {boolean} [opcoes.menu] - menu ⋮: sobe de baixo no telemóvel, abre de lado em ecrãs largos
 * @param {boolean} [opcoes.larga] - janela mais larga (pré-visualização de cânticos)
 * @param {boolean} [opcoes.manter] - ao fechar fica escondida na página
 * @param {Node} [opcoes.extraCabecalho] - botões ao lado do título
 * @param {string} [opcoes.id] - id da caixa (para o CSS ou para a encontrar)
 * @param {Function} [opcoes.aoFechar] - chamada depois de fechar, com o histórico já certo
 */
export function criarCaixa(opcoes) {
	const {
		titulo = "", conteudo = null, botoes = [], lateral = false, menu = false, larga = false,
		manter = false, extraCabecalho = null, id = null, aoFechar = null
	} = opcoes;
	const idTitulo = `ui-titulo-${++contadorCaixas}`;
	const estilo = menu ? "menu" : lateral ? "lateral" : "janela";

	const fundo = document.createElement("div");
	fundo.className = estilo === "janela" ? "ui-fundo" : `ui-fundo ui-fundo-${estilo}`;
	fundo.hidden = true;

	const caixa = document.createElement("section");
	caixa.className = `ui-caixa ui-${estilo}${larga ? " ui-larga" : ""}`;
	caixa.setAttribute("role", "dialog");
	caixa.setAttribute("aria-modal", "true");
	caixa.setAttribute("aria-labelledby", idTitulo);
	caixa.tabIndex = -1;
	if (id) caixa.id = id;

	const cabecalho = document.createElement("header");
	cabecalho.className = "ui-cabecalho";
	const h2 = document.createElement("h2");
	h2.className = "ui-titulo";
	h2.id = idTitulo;
	h2.textContent = titulo;
	const acoes = document.createElement("div");
	acoes.className = "ui-cabecalho-acoes";
	if (extraCabecalho) acoes.appendChild(extraCabecalho);
	const btnFechar = document.createElement("button");
	btnFechar.type = "button";
	btnFechar.className = "ui-fechar";
	btnFechar.title = "Fechar";
	btnFechar.setAttribute("aria-label", "Fechar");
	btnFechar.textContent = "✕";
	acoes.appendChild(btnFechar);
	cabecalho.append(h2, acoes);

	const corpo = document.createElement("div");
	corpo.className = "ui-corpo";
	if (typeof conteudo === "string") corpo.innerHTML = conteudo;
	else if (conteudo) corpo.appendChild(conteudo);
	// Pesquisa (Índice, Adicionar cântico): o corpo não faz scroll, só a lista
	if (conteudo?.classList?.contains("ui-pesquisa")) corpo.classList.add("ui-corpo-pesquisa");

	caixa.append(cabecalho, corpo);

	let rodape = null;
	if (botoes.length) {
		rodape = document.createElement("footer");
		rodape.className = "ui-rodape";
		for (const b of botoes) {
			const botao = document.createElement("button");
			botao.type = "button";
			botao.className = b.classe || "btn-primario";
			if (b.id) botao.id = b.id;
			botao.textContent = b.texto;
			botao.addEventListener("click", () => b.acao(controlo, botao));
			rodape.appendChild(botao);
		}
		caixa.appendChild(rodape);
	}

	fundo.appendChild(caixa);
	let focoAnterior = null;
	let libertar = null;

	const controlo = {
		fundo, caixa, corpo, rodape, cabecalho,
		get aberta() { return !fundo.hidden; },
		definirTitulo(texto) { h2.textContent = texto; },
		abrir() {
			if (!fundo.isConnected) document.body.appendChild(fundo);
			if (!fundo.hidden) return controlo;
			focoAnterior = document.activeElement;
			fundo.style.zIndex = String(500 + camadas.length * 10);
			fundo.hidden = false;
			libertar = abrirCamada(() => controlo.fechar());
			// Foco dentro da caixa (teclado e leitores de ecrã); [autofocus] tem prioridade
			(caixa.querySelector("[autofocus]") || caixa).focus({ preventScroll: true });
			return controlo;
		},
		/** Fecha; devolve uma promessa que se cumpre com o histórico já certo */
		fechar() {
			if (fundo.hidden) return esperaHistoria;
			fundo.hidden = true;
			const espera = libertar ? libertar() : esperaHistoria;
			libertar = null;
			if (!manter) fundo.remove();
			if (focoAnterior?.isConnected) focoAnterior.focus({ preventScroll: true });
			if (aoFechar) espera.then(() => aoFechar());
			return espera;
		}
	};

	btnFechar.addEventListener("click", () => controlo.fechar());
	// Tocar fora fecha (só se o toque começar e acabar no fundo: arrastar texto não fecha)
	let inicioNoFundo = false;
	fundo.addEventListener("pointerdown", (e) => { inicioNoFundo = e.target === fundo; });
	fundo.addEventListener("click", (e) => {
		if (e.target === fundo && inicioNoFundo) controlo.fechar();
	});

	return controlo;
}

/** Janela ao centro, já aberta. */
export function abrirJanela(opcoes) {
	return criarCaixa({ ...opcoes, lateral: false }).abrir();
}

/** Painel à direita, já aberto. */
export function abrirPainel(opcoes) {
	return criarCaixa({ ...opcoes, lateral: true }).abrir();
}

/** Menu ⋮ (de baixo no telemóvel, de lado em ecrãs largos), já aberto. */
export function abrirMenu(opcoes) {
	return criarCaixa({ ...opcoes, menu: true }).abrir();
}

// =============================================================================
// 3. JANELAS DE AVISO, CONFIRMAÇÃO E TEXTO
// Devolvem promessas (as do browser paravam a página e não tinham o aspeto da app).
//   await avisar("Código alterado.")
//   if (await confirmar({ titulo, mensagem, botao: "Apagar", perigo: true })) …
//   const codigo = await pedirTexto({ titulo, mensagem, tipo: "password" })   → texto ou null
//   notificar("Link copiado")                                                 → aviso curto, sem botões
// =============================================================================

function textoEmParagrafo(texto) {
	const p = document.createElement("p");
	p.className = "ui-dialogo-texto";
	p.textContent = texto || "";
	return p;
}

/** Aviso com um botão. Cumpre-se quando fecha. */
export function avisar(mensagem, { titulo = "", botao = "OK" } = {}) {
	return new Promise((cumprir) => {
		const janela = abrirJanela({
			titulo,
			conteudo: textoEmParagrafo(mensagem),
			botoes: [{ texto: botao, acao: (c) => c.fechar() }],
			aoFechar: () => cumprir()
		});
		janela.caixa.setAttribute("role", "alertdialog");
		janela.rodape.lastElementChild.focus({ preventScroll: true });
	});
}

/** Pergunta sim/não. Cumpre-se com true (botão principal) ou false (Cancelar, ✕, Esc, voltar). */
export function confirmar({ titulo = "", mensagem = "", botao = "OK", cancelar = "Cancelar", perigo = false } = {}) {
	return new Promise((cumprir) => {
		let resposta = false;
		const janela = abrirJanela({
			titulo,
			conteudo: textoEmParagrafo(mensagem),
			botoes: [
				{ texto: cancelar, classe: "btn-secundario", acao: (c) => c.fechar() },
				{ texto: botao, classe: perigo ? "btn-primario btn-perigo" : "btn-primario", acao: (c) => { resposta = true; c.fechar(); } }
			],
			aoFechar: () => cumprir(resposta)
		});
		janela.caixa.setAttribute("role", "alertdialog");
		janela.rodape.lastElementChild.focus({ preventScroll: true });
	});
}

/**
 * Pede um texto. Cumpre-se com o texto (sem espaços nas pontas) ou null se cancelar.
 * validar(texto) → mensagem de erro, ou null se estiver bem (a janela só fecha quando está bem).
 */
export function pedirTexto({
	titulo = "", mensagem = "", valor = "", tipo = "text", rotulo = "", botao = "OK",
	cancelar = "Cancelar", validar = null, autocomplete = "off"
} = {}) {
	return new Promise((cumprir) => {
		let resposta = null;
		const form = document.createElement("form");
		if (mensagem) form.appendChild(textoEmParagrafo(mensagem));
		const campo = document.createElement("input");
		campo.className = "ui-campo";
		campo.type = tipo;
		campo.value = valor;
		campo.autocomplete = autocomplete;
		campo.setAttribute("aria-label", rotulo || titulo || mensagem);
		if (tipo === "password") campo.name = "password";
		const erro = document.createElement("p");
		erro.className = "ui-erro";
		erro.setAttribute("role", "alert");
		form.append(campo, erro);

		const aceitar = (janela) => {
			const texto = campo.value.trim();
			const problema = validar ? validar(texto) : null;
			if (problema) {
				erro.textContent = problema;
				campo.focus();
				return;
			}
			resposta = texto;
			janela.fechar();
		};
		const janela = abrirJanela({
			titulo,
			conteudo: form,
			botoes: [
				{ texto: cancelar, classe: "btn-secundario", acao: (c) => c.fechar() },
				{ texto: botao, acao: (c) => aceitar(c) }
			],
			aoFechar: () => cumprir(resposta)
		});
		form.addEventListener("submit", (e) => { e.preventDefault(); aceitar(janela); });
		campo.focus({ preventScroll: true });
		if (valor) campo.select();
	});
}

let _notificacao = null;

/** Aviso curto em baixo, que desaparece sozinho ("Link copiado"). */
export function notificar(texto, ms = 2200) {
	_notificacao?.remove();
	const n = document.createElement("div");
	n.className = "ui-notificacao";
	n.setAttribute("role", "status");
	n.textContent = texto;
	document.body.appendChild(n);
	_notificacao = n;
	setTimeout(() => n.remove(), ms);
}

// =============================================================================
// 4. COMPONENTES (editores; nas páginas de leitura há o balão)
// =============================================================================

// Navegação (usado em /cantico e /folha): só os botões; cada página liga os seus cliques
class NavComp extends HTMLElement {
	connectedCallback() {
		if (this.dataset.pronto === "true") return;
		this.dataset.pronto = "true";
		this.innerHTML = `
			<div id="nav-comp-inner">
				<button id="btn-anterior" title="Anterior">‹</button>
				<button id="btn-indice"   title="Índice">≡</button>
				<button id="btn-seguinte" title="Seguinte">›</button>
			</div>
		`;
	}
}
customElements.define("nav-comp", NavComp);

/**
 * Transposição e capo: − tom +  [capo]  Repor.
 *   const t = document.createElement("transp-comp");
 *   t.configurar({ tom: "C", capoOriginal: 4, semitons: 0, capo: null, notacao: "latino" });
 *   t.addEventListener("transposicao", e => ... e.detail.semitons, e.detail.capo ...);
 * tom é o das formas escritas; o valor mostrado é o tom que soa e, com capo, as formas: "Mi (Dó)".
 * semitons é quanto sobe o tom que soa; capo é o escolhido (null = o do cântico).
 * referencia / capoReferencia são os valores para onde "Repor" volta
 * (numa folha: os definidos no editor da folha).
 * O componente atualiza-se sozinho e avisa com o evento "transposicao" (sobe no DOM).
 */
class TranspComp extends HTMLElement {
	constructor() {
		super();
		this.tom = "";
		this.capoOriginal = 0;
		this.semitons = 0;
		this.capo = 0;
		this.referencia = 0;
		this.capoReferencia = 0;
		this.notacao = "anglo";
	}

	connectedCallback() {
		if (this.dataset.pronto === "true") return;
		this.dataset.pronto = "true";
		this.classList.add("transp-comp");
		const opcoesCapo = Array.from({ length: 12 }, (_, n) =>
			`<option value="${n}">${n === 0 ? "Sem capo" : `Capo ${n}`}</option>`).join("");
		this.innerHTML = `
			<div class="transp-comp-inner">
				<button type="button" class="btn-transp-menos" title="Descer meio tom">−</button>
				<span   class="spn-transp-valor"></span>
				<button type="button" class="btn-transp-mais" title="Subir meio tom">+</button>
				<select class="sel-transp-capo" title="Capo (traste)" aria-label="Capo">${opcoesCapo}</select>
				<button type="button" class="btn-transp-reset btn-texto">Repor</button>
			</div>
		`;
		this.querySelector(".btn-transp-menos").addEventListener("click", () => this._mudar((this.semitons - 1) % 12, this.capo));
		this.querySelector(".btn-transp-mais").addEventListener("click", () => this._mudar((this.semitons + 1) % 12, this.capo));
		this.querySelector(".sel-transp-capo").addEventListener("change", (e) => this._mudar(this.semitons, Number(e.target.value)));
		this.querySelector(".btn-transp-reset").addEventListener("click", () => this._mudar(this.referencia, this.capoReferencia));
		this.atualizar();
	}

	configurar({
		tom = this.tom, capoOriginal = this.capoOriginal, semitons = this.semitons, capo,
		referencia = this.referencia, capoReferencia, notacao = this.notacao
	} = {}) {
		this.tom = tom || "";
		this.capoOriginal = lerCapo(capoOriginal);
		this.semitons = Number(semitons) || 0;
		this.referencia = Number(referencia) || 0;
		// Sem capo escolhido: o do cântico
		this.capo = capo === undefined ? this.capo : (capo === null ? this.capoOriginal : lerCapo(capo));
		this.capoReferencia = capoReferencia === undefined || capoReferencia === null
			? this.capoOriginal : lerCapo(capoReferencia);
		this.notacao = notacao;
		this.atualizar();
		return this;
	}

	atualizar() {
		const valor = this.querySelector(".spn-transp-valor");
		if (!valor) return; // ainda não está na página
		const t = tonalidade({ tom: this.tom, capoOriginal: this.capoOriginal, semitons: this.semitons, capo: this.capo });
		const soa = converterAcorde(t.soa, this.notacao);
		const formas = converterAcorde(t.formas, this.notacao);
		valor.textContent = soa ? (t.capo ? `${soa} (${formas})` : soa) : "…";
		valor.title = soa ? (t.capo ? `Soa em ${soa}; acordes de ${formas} com capo ${t.capo}` : `Soa em ${soa}`) : "";
		this.querySelector(".sel-transp-capo").value = String(t.capo);
		this.querySelector(".btn-transp-reset").disabled =
			this.semitons === this.referencia && this.capo === this.capoReferencia;
	}

	_mudar(semitons, capo) {
		if (semitons === -0) semitons = 0;
		if (semitons === this.semitons && capo === this.capo) return;
		this.semitons = semitons;
		this.capo = capo;
		this.atualizar();
		this.dispatchEvent(new CustomEvent("transposicao", { detail: { semitons, capo }, bubbles: true }));
	}
}
customElements.define("transp-comp", TranspComp);

/** Cria um <transp-comp> já configurado. */
export function criarTransposicao(config) {
	const t = document.createElement("transp-comp");
	t.configurar(config);
	return t;
}

// =============================================================================
// 5. BALÃO DE TOM E CAPO (páginas de leitura)
// Fechado: um botão "♪ Mi" em baixo à direita. Aberto: Tom e Capo com − valor +,
// "×" para voltar ao de referência (o do cântico, ou o da folha numa folha).
// O tom mostrado é o que soa; mudar o capo mantém o tom que soa e muda as formas.
//
//   const balao = criarBalao(contentor, { aoMudar(semitons, capo) { … }, sinal })
//   balao.configurar({ titulo, sub, tom, capoOriginal, semitons, capo, referencia, capoReferencia, notacao, visivel })
//   balao.fechar()
// =============================================================================

const NOTAS_SEM_ACENTO = { do: "Dó", re: "Ré", mi: "Mi", fa: "Fá", sol: "Sol", la: "Lá", si: "Si" };

/** "fa#", "Sib", "E", "ré" → altura de 0 a 11, ou null se não for uma nota */
export function lerNotaEscrita(texto) {
	const limpo = String(texto || "").trim().replace(/♯/g, "#");
	if (!limpo) return null;
	const semAcento = limpo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
	const latina = Object.keys(NOTAS_SEM_ACENTO).find(n => semAcento.startsWith(n));
	const escrito = latina
		? NOTAS_SEM_ACENTO[latina] + limpo.slice(latina.length)
		: limpo[0].toUpperCase() + limpo.slice(1);
	const lido = lerAcorde(escrito);
	return lido ? lido.altura : null;
}

const mod12 = (n) => ((n % 12) + 12) % 12;

export function criarBalao(contentor, { aoMudar = null, sinal = undefined } = {}) {
	const estado = {
		titulo: "", sub: "", tom: "", capoOriginal: 0, semitons: 0, capo: 0,
		referencia: 0, capoReferencia: 0, notacao: "anglo", visivel: true
	};

	const fechado = document.createElement("button");
	fechado.type = "button";
	fechado.className = "balao-fechado";
	fechado.title = "Tom e capo";

	const aberto = document.createElement("div");
	aberto.className = "balao";
	aberto.hidden = true;
	aberto.setAttribute("role", "dialog");
	aberto.setAttribute("aria-label", "Tom e capo");
	aberto.innerHTML = `
		<div class="balao-cab">
			<div class="balao-nome"></div>
			<button type="button" class="icone" data-fechar title="Fechar">⌄</button>
		</div>
		<div class="balao-controlo" data-controlo="tom">
			<button type="button" class="balao-repor" title="Voltar ao tom original">×</button>
			<label>Tom</label>
			<button type="button" class="balao-passo" data-passo="-1" title="Descer meio tom">−</button>
			<input type="text" inputmode="text" autocomplete="off" spellcheck="false" aria-label="Tom (o que soa)">
			<button type="button" class="balao-passo" data-passo="1" title="Subir meio tom">+</button>
		</div>
		<div class="balao-controlo" data-controlo="capo">
			<button type="button" class="balao-repor" title="Voltar ao capo original">×</button>
			<label>Capo</label>
			<button type="button" class="balao-passo" data-passo="-1" title="Capo um traste abaixo">−</button>
			<input type="text" inputmode="numeric" autocomplete="off" aria-label="Capo (traste)">
			<button type="button" class="balao-passo" data-passo="1" title="Capo um traste acima">+</button>
		</div>
		<div class="balao-soa"></div>
	`;
	contentor.append(fechado, aberto);

	const [linhaTom, linhaCapo] = aberto.querySelectorAll(".balao-controlo");
	const campoTom = linhaTom.querySelector("input");
	const campoCapo = linhaCapo.querySelector("input");
	let libertar = null;

	function desenhar() {
		const t = tonalidade({ tom: estado.tom, capoOriginal: estado.capoOriginal, semitons: estado.semitons, capo: estado.capo });
		const soa = converterAcorde(t.soa, estado.notacao) || "…";
		const formas = converterAcorde(t.formas, estado.notacao);
		fechado.innerHTML = `<span aria-hidden="true">♪</span> ${escaparHtml(soa)}${t.capo ? ` <small>· capo ${t.capo}</small>` : ""}`;
		fechado.setAttribute("aria-label", `Tom ${soa}${t.capo ? `, capo ${t.capo}` : ""}. Mudar tom e capo`);
		aberto.querySelector(".balao-nome").innerHTML =
			`${escaparHtml(estado.titulo)}${estado.sub ? `<small>${escaparHtml(estado.sub)}</small>` : ""}`;
		if (document.activeElement !== campoTom) campoTom.value = soa;
		if (document.activeElement !== campoCapo) campoCapo.value = String(t.capo);
		linhaTom.querySelector(".balao-repor").classList.toggle("visivel", estado.semitons !== estado.referencia);
		linhaCapo.querySelector(".balao-repor").classList.toggle("visivel", estado.capo !== estado.capoReferencia);
		aberto.querySelector(".balao-soa").innerHTML = t.capo
			? `Tocar com formas de <b>${escaparHtml(formas)}</b> no capo ${t.capo}`
			: "Sem capo";
		const mostrar = estado.visivel && Boolean(estado.tom);
		fechado.hidden = !mostrar || !aberto.hidden;
		if (!mostrar && !aberto.hidden) fechar();
	}

	function mudar(semitons, capo) {
		semitons = semitons % 12;
		if (Object.is(semitons, -0)) semitons = 0;
		capo = Math.max(0, Math.min(11, capo));
		if (semitons === estado.semitons && capo === estado.capo) { desenhar(); return; }
		estado.semitons = semitons;
		estado.capo = capo;
		desenhar();
		aoMudar?.(semitons, capo);
	}

	function abrir() {
		if (!aberto.hidden) return;
		aberto.hidden = false;
		fechado.hidden = true;
		libertar = abrirCamada(fechar);
		desenhar();
	}

	function fechar() {
		if (aberto.hidden) return;
		aberto.hidden = true;
		libertar?.();
		libertar = null;
		desenhar();
	}

	fechado.addEventListener("click", abrir);
	aberto.querySelector("[data-fechar]").addEventListener("click", fechar);
	linhaTom.querySelectorAll("[data-passo]").forEach(b => b.addEventListener("click", () =>
		mudar(estado.semitons + Number(b.dataset.passo), estado.capo)));
	linhaCapo.querySelectorAll("[data-passo]").forEach(b => b.addEventListener("click", () =>
		mudar(estado.semitons, estado.capo + Number(b.dataset.passo))));
	linhaTom.querySelector(".balao-repor").addEventListener("click", () => mudar(estado.referencia, estado.capo));
	linhaCapo.querySelector(".balao-repor").addEventListener("click", () => mudar(estado.semitons, estado.capoReferencia));

	// Escrever o tom: "Mi", "fa#", "Bb"… (o que soa); o capo: 0 a 11
	campoTom.addEventListener("change", () => {
		const alvo = lerNotaEscrita(campoTom.value);
		const base = lerAcorde(String(estado.tom).trim())?.altura;
		campoTom.blur();
		if (alvo === null || base === undefined) { desenhar(); return; }
		let semitons = mod12(alvo - base - estado.capoOriginal);
		if (semitons > 6) semitons -= 12;
		mudar(semitons, estado.capo);
	});
	campoCapo.addEventListener("change", () => {
		const n = parseInt(campoCapo.value, 10);
		campoCapo.blur();
		if (!Number.isFinite(n) || n < 0 || n > 11) { desenhar(); return; }
		mudar(estado.semitons, n);
	});
	[campoTom, campoCapo].forEach(c => {
		c.addEventListener("focus", () => c.select());
		c.addEventListener("keydown", (e) => { if (e.key === "Enter") c.blur(); });
	});

	// Tocar fora fecha
	document.addEventListener("pointerdown", (e) => {
		if (!aberto.hidden && aberto.isConnected && !aberto.contains(e.target) && !fechado.contains(e.target)) fechar();
	}, { capture: true, signal: sinal });

	return {
		configurar(novo = {}) {
			Object.assign(estado, novo);
			estado.capoOriginal = lerCapo(estado.capoOriginal);
			estado.semitons = Number(estado.semitons) || 0;
			estado.referencia = Number(estado.referencia) || 0;
			if (novo.capo === null || novo.capo === undefined) {
				if ("capo" in novo) estado.capo = estado.capoOriginal;
			} else {
				estado.capo = lerCapo(novo.capo);
			}
			estado.capoReferencia = novo.capoReferencia === null || novo.capoReferencia === undefined
				? estado.capoOriginal : lerCapo(novo.capoReferencia);
			desenhar();
		},
		abrir,
		fechar,
		get aberto() { return !aberto.hidden; }
	};
}

// =============================================================================
// 6. GESTOS: deslizar para o lado e setas do teclado (← →) mudam de cântico
//   ligarGestos(elemento, mover, sinal)   → mover(1) seguinte, mover(-1) anterior
// =============================================================================

const LIMIAR_DESLIZAR = 60; // px na horizontal, e pelo menos o dobro do que andou na vertical

export function ligarGestos(elemento, mover, sinal) {
	let inicio = null;
	elemento.addEventListener("touchstart", (e) => {
		inicio = e.touches.length === 1 && !e.target.closest("input, textarea, select, .balao, .indice-flutuante")
			? { x: e.touches[0].clientX, y: e.touches[0].clientY }
			: null;
	}, { passive: true, signal: sinal });
	elemento.addEventListener("touchmove", (e) => {
		if (e.touches.length > 1) inicio = null; // dois dedos: é zoom, não deslizar
	}, { passive: true, signal: sinal });
	elemento.addEventListener("touchend", (e) => {
		if (!inicio) return;
		const t = e.changedTouches[0];
		const dx = t.clientX - inicio.x;
		const dy = t.clientY - inicio.y;
		inicio = null;
		if (Math.abs(dx) >= LIMIAR_DESLIZAR && Math.abs(dx) > 2 * Math.abs(dy)) mover(dx < 0 ? 1 : -1);
	}, { passive: true, signal: sinal });

	document.addEventListener("keydown", (e) => {
		if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
		if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
		if (haCamadas()) return;
		if (e.key === "ArrowRight") { e.preventDefault(); mover(1); }
		else if (e.key === "ArrowLeft") { e.preventDefault(); mover(-1); }
	}, { signal: sinal });
}

/** Animação curta ao mudar de cântico (dir: 1 seguinte, -1 anterior) */
export function animarEntrada(elemento, dir) {
	if (!dir || !elemento) return;
	elemento.style.setProperty("--dx", dir > 0 ? "24px" : "-24px");
	elemento.classList.remove("deslizar");
	void elemento.offsetWidth;
	elemento.classList.add("deslizar");
}

// =============================================================================
// 7. TAMANHO DA LETRA
// "Automático" (preferência tamanhoLetra = null): a linha mais longa cabe na largura (como antes).
// Escolhido (A− A+ no menu, ou zoom de dois dedos sobre a letra): tamanho fixo em px,
// e as linhas longas passam para a linha de baixo em vez de encolher.
// Tamanho próprio: a página pode ter o seu (a folha guarda um por cântico, neste dispositivo);
// quando o tem, A− A+ e o zoom mudam esse, e o geral fica como estava.
// =============================================================================

const TAMANHO_MIN = 12;
const TAMANHO_MAX = 40;
const TAMANHO_PASSO = 2;
const TAMANHO_REFERENCIA = 18; // = 100 %

const limitarTamanho = (n) => Math.max(TAMANHO_MIN, Math.min(TAMANHO_MAX, Math.round(n / TAMANHO_PASSO) * TAMANHO_PASSO));

// { obter: () => px ou null, definir: (px ou null) => void } da página aberta; o router limpa ao mudar de página
let _tamanhoProprio = null;

/** A folha diz onde está o tamanho do cântico à vista (null: só há o tamanho geral) */
export function definirTamanhoProprio(fonte) {
	_tamanhoProprio = fonte || null;
}

function tamanhoGeral() {
	const n = Number(preferencias.obter("tamanhoLetra"));
	return Number.isFinite(n) && n > 0 ? limitarTamanho(n) : null;
}

function tamanhoProprio() {
	const n = Number(_tamanhoProprio?.obter());
	return Number.isFinite(n) && n > 0 ? limitarTamanho(n) : null;
}

function tamanhoEscolhido() {
	return tamanhoProprio() ?? tamanhoGeral();
}

/** Grava o tamanho: no da página, se o há; senão, no geral (null = automático) */
function gravarTamanho(px) {
	if (_tamanhoProprio) {
		_tamanhoProprio.definir(px);
		ajustarTodasAsLetras();
		document.dispatchEvent(new CustomEvent("tamanho-letra-alterado"));
	} else {
		preferencias.definir("tamanhoLetra", px);
	}
}

function aplicarTamanhoFixo(container, px) {
	container.style.setProperty("--font-size-acorde", px + "px");
	container.style.setProperty("--font-size-silaba", px + "px");
	container.style.setProperty("--font-size-label", Math.max(11, px * 0.7) + "px");
	container.classList.add("letra-fixa");
}

/**
 * Ajusta o tamanho da letra de um cântico: o escolhido ou, em "Automático",
 * o que faz caber a linha mais longa na largura.
 * @param {HTMLElement} container - o .cantico-letra
 */
export function ajustarTamanhoLetra(container) {
	if (!container) return;

	const fixo = tamanhoEscolhido();
	if (fixo) {
		aplicarTamanhoFixo(container, fixo);
		return;
	}
	container.classList.remove("letra-fixa");

	// 1. Tamanho base pequeno, para medir
	container.style.setProperty("--font-size-acorde", "10px");
	container.style.setProperty("--font-size-silaba", "10px");
	container.style.setProperty("--font-size-label", "8px");

	const containerWidth = container.clientWidth;
	let maxLinhaWidth = 0;

	// 2. Largura real da maior linha
	container.querySelectorAll(".linha-letra").forEach(linha => {
		linha.style.width = "max-content";
		const w = linha.scrollWidth;
		if (w > maxLinhaWidth) maxLinhaWidth = w;
		linha.style.width = "";
	});

	// 3. Proporção (base 10) ajustada à largura disponível
	if (maxLinhaWidth > 0) {
		const ratio = containerWidth / maxLinhaWidth;
		let novoTamanho = (10 * ratio) - 0.5;

		const maxStr = getComputedStyle(document.documentElement).getPropertyValue("--font-size-max");
		const maxVal = parseFloat(maxStr) || 22;
		novoTamanho = Math.min(novoTamanho, maxVal); // não fica gigante em refrões curtos
		novoTamanho = Math.max(novoTamanho, 5);      // limite mínimo

		container.style.setProperty("--font-size-acorde", novoTamanho + "px");
		container.style.setProperty("--font-size-silaba", novoTamanho + "px");
		container.style.setProperty("--font-size-label", Math.max(10, novoTamanho * 0.7) + "px");
	}
}

/** Ajusta todos os cânticos visíveis (páginas e janelas). Há um só "resize" para toda a app. */
export function ajustarTodasAsLetras() {
	document.querySelectorAll("#app .cantico-letra, .ui-caixa .cantico-letra").forEach(ajustarTamanhoLetra);
}
window.addEventListener("resize", ajustarTodasAsLetras);
document.addEventListener("preferencia-alterada", (e) => {
	if (e.detail?.chave === "tamanhoLetra") ajustarTodasAsLetras();
});

/** O tamanho que se vê agora (o escolhido, ou o automático do 1.º cântico na página) */
function tamanhoAtual() {
	const fixo = tamanhoEscolhido();
	if (fixo) return fixo;
	const letra = document.querySelector("#app .cantico-letra");
	const px = letra ? parseFloat(letra.style.getPropertyValue("--font-size-silaba")) : NaN;
	return Number.isFinite(px) ? px : TAMANHO_REFERENCIA;
}

/** A− (passo -1) ou A+ (passo 1). Parte do tamanho que se vê, mesmo em "Automático". */
export function mudarTamanhoLetra(passo) {
	const novo = limitarTamanho(tamanhoAtual() + passo * TAMANHO_PASSO);
	gravarTamanho(novo);
	return novo;
}

/** Na folha, com tamanho próprio: volta ao geral. Senão: volta ao automático. */
export function reporTamanhoLetra() {
	if (_tamanhoProprio && tamanhoProprio()) gravarTamanho(null);
	else preferencias.definir("tamanhoLetra", null);
}

/** "Automático", "120 %" ou "120 % · só este cântico nesta folha" (para o menu) */
export function descreverTamanhoLetra() {
	const fixo = tamanhoEscolhido();
	const texto = fixo ? `${Math.round(fixo / TAMANHO_REFERENCIA * 100)} %` : "Automático (cabe na largura)";
	return tamanhoProprio() ? `${texto} · só este cântico nesta folha` : texto;
}

/** proprio: há tamanho deste cântico; porCantico: a página guarda um por cântico (folha) */
export function limitesTamanhoLetra() {
	const fixo = tamanhoEscolhido();
	return {
		minimo: fixo === TAMANHO_MIN, maximo: fixo === TAMANHO_MAX,
		escolhido: Boolean(fixo), proprio: Boolean(tamanhoProprio()), porCantico: Boolean(_tamanhoProprio)
	};
}

/**
 * Zoom de dois dedos em toda a área do cântico: muda o tamanho em passos de 2 px e grava ao largar.
 * Fora da área: a barra de cima, a navegação de baixo, o balão, o índice e as janelas.
 * O zoom da página está desligado no index.html (user-scalable=no) e, para o iPhone, que o ignora,
 * as páginas de leitura têm touch-action: pan-y (style.css).
 */
const FORA_DA_AREA_DO_CANTICO = ".barra, .nav-baixo, .balao, .balao-fechado, .leitura-indice, .indice-flutuante, .ui-fundo";

export function ligarZoomLetra(elemento, sinal) {
	let distanciaInicial = 0;
	let tamanhoInicial = 0;
	let ultimo = null;
	const distancia = (e) => Math.hypot(
		e.touches[0].clientX - e.touches[1].clientX,
		e.touches[0].clientY - e.touches[1].clientY
	);
	const foraDaArea = (e) => [...e.touches].some(t => t.target instanceof Element && t.target.closest(FORA_DA_AREA_DO_CANTICO));

	elemento.addEventListener("touchstart", (e) => {
		if (e.touches.length !== 2 || foraDaArea(e)) return;
		distanciaInicial = distancia(e) || 1;
		tamanhoInicial = tamanhoAtual();
		ultimo = null;
	}, { passive: true, signal: sinal });

	elemento.addEventListener("touchmove", (e) => {
		if (e.touches.length !== 2 || !distanciaInicial) return;
		e.preventDefault();
		const novo = limitarTamanho(tamanhoInicial * distancia(e) / distanciaInicial);
		if (novo === ultimo) return;
		ultimo = novo;
		document.querySelectorAll("#app .cantico-letra").forEach(c => aplicarTamanhoFixo(c, novo));
	}, { passive: false, signal: sinal });

	const largar = (e) => {
		if (!distanciaInicial || e.touches.length >= 2) return;
		distanciaInicial = 0;
		if (ultimo !== null && ultimo !== tamanhoEscolhido()) gravarTamanho(ultimo);
		ultimo = null;
	};
	elemento.addEventListener("touchend", largar, { passive: true, signal: sinal });
	elemento.addEventListener("touchcancel", largar, { passive: true, signal: sinal });
}

// =============================================================================
// 8. MENU DA PÁGINA, ESTADOS E PEQUENAS AJUDAS
// =============================================================================

// Cada página diz o que o seu menu ⋮ tem (o painel.js desenha-o). O router limpa ao mudar de página.
//   definirMenuPagina({ atalhos: [{ icone, texto, acao }], seccao: { titulo, opcoes: [{ icone, texto, sub, acao, perigo }] }, mostrar: true })
let _menuPagina = null;

export function definirMenuPagina(config) {
	_menuPagina = config || null;
}

export function menuPagina() {
	return _menuPagina;
}

/**
 * Estado no lugar do conteúdo: a carregar, não encontrado, sem rede, erro.
 *   mostrarEstado(el, { tipo: "carregar" })
 *   mostrarEstado(el, { tipo: "erro", titulo, texto, acoes: [{ texto, acao }] })
 */
export function mostrarEstado(elemento, { tipo = "erro", titulo = "", texto = "", acoes = [] } = {}) {
	if (!elemento) return;
	const semRede = tipo === "rede" || (tipo === "erro" && navigator.onLine === false);
	const icones = { carregar: "", vazio: "📄", erro: "⚠️", rede: "📡" };
	const padrao = {
		carregar: ["A carregar…", ""],
		vazio: ["Não encontrado", "Pode ter sido apagado, ou o link está incompleto."],
		erro: ["Não foi possível abrir", "Tente outra vez daqui a pouco."],
		rede: ["Sem ligação à internet", "Verifique a rede e tente outra vez."]
	};
	const chave = semRede ? "rede" : tipo;
	const [t, x] = padrao[chave] || padrao.erro;

	elemento.innerHTML = `
		<div class="estado" role="${tipo === "carregar" ? "status" : "alert"}">
			<div class="estado-icone">${tipo === "carregar" ? '<span class="a-carregar" aria-hidden="true"></span>' : icones[chave]}</div>
			<div class="estado-titulo"></div>
			<div class="estado-texto"></div>
			<div class="estado-acoes"></div>
		</div>`;
	elemento.querySelector(".estado-titulo").textContent = titulo || t;
	elemento.querySelector(".estado-texto").textContent = texto || x;
	const zona = elemento.querySelector(".estado-acoes");
	for (const a of acoes) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "btn-secundario";
		b.textContent = a.texto;
		b.addEventListener("click", a.acao);
		zona.appendChild(b);
	}
}

/** Entra ou sai do ecrã inteiro */
export async function alternarEcraInteiro() {
	try {
		if (document.fullscreenElement) await document.exitFullscreen();
		else await document.documentElement.requestFullscreen();
	} catch (erro) {
		console.error("Erro ao alternar o ecrã inteiro:", erro);
	}
}

/** Partilha um link (folha do telemóvel; senão, copia) */
export async function partilharLink(url, titulo = "") {
	if (navigator.share) {
		try {
			await navigator.share({ title: titulo, url });
			return;
		} catch (erro) {
			if (erro?.name === "AbortError") return; // cancelou
		}
	}
	await copiarTexto(url, "Link copiado");
}

/** Copia para a área de transferência e avisa */
export async function copiarTexto(texto, aviso = "Copiado") {
	try {
		await navigator.clipboard.writeText(texto);
		notificar(aviso);
	} catch {
		await avisar(texto, { titulo: "Copie o texto" });
	}
}

// Linha por baixo da barra de cima quando a página já desceu
window.addEventListener("scroll", () => {
	document.querySelector(".barra")?.classList.toggle("com-linha", window.scrollY > 4);
}, { passive: true });

/** "2026-12-25" → "25 de dezembro de 2026" (mes: "long") ou "25/12/2026"… ("short"). "" se não houver data. */
export function dataPorExtenso(data, mes = "long") {
	if (!data) return "";
	return new Date(data + "T00:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: mes, year: "numeric" });
}

/** Endereço da imagem de um QR code para um texto (serviço api.qrserver.com) */
export function urlQRCode(texto, tamanho = 200) {
	return `https://api.qrserver.com/v1/create-qr-code/?size=${tamanho}x${tamanho}&data=${encodeURIComponent(texto)}`;
}

// =============================================================================
// 9. DIAGNÓSTICO TEMPORÁRIO (zoom no tablet, 2026-12-20): sai quando o erro estiver resolvido
// Liga-se com "&diagnostico" no endereço (ex.: #/folha?id=…&diagnostico) e fica ligado até fechar o separador.
// Mostra no canto: ecrã, página, zoom, ecrã inteiro, browser e os últimos toques. Não muda nada na app.
// =============================================================================

function iniciarDiagnostico() {
	if (typeof window === "undefined" || window.__diagnostico) return;
	window.__diagnostico = true;

	const quadro = document.createElement("pre");
	quadro.id = "diagnostico";
	quadro.style.cssText = "position:fixed;top:4px;left:4px;z-index:99999;margin:0;padding:6px 8px;max-width:calc(100vw - 8px);" +
		"background:rgba(0,0,0,.82);color:#7fff7f;font:11px/1.35 monospace;white-space:pre-wrap;pointer-events:none;border-radius:6px";
	document.body.appendChild(quadro);

	const toques = [];		// últimos gestos
	let gesto = null;		// gesto em curso
	const descrever = (alvo) => {
		if (!(alvo instanceof Element)) return "?";
		const c = String(alvo.className || "").split(" ").filter(Boolean)[0];
		return alvo.tagName.toLowerCase() + (alvo.id ? "#" + alvo.id : "") + (c ? "." + c : "");
	};
	const r = (n) => Math.round(n * 100) / 100;

	window.addEventListener("touchstart", (e) => {
		if (!gesto) gesto = { max: 0, alvos: new Set(), moves: 0, cancelaveis: 0, travados: 0, zoomInicio: r(window.visualViewport?.scale ?? 1) };
		gesto.max = Math.max(gesto.max, e.touches.length);
		[...e.touches].forEach(t => gesto.alvos.add(descrever(t.target)));
	}, { capture: true, passive: true });

	// Sem "capture": a janela é a última a ouvir, por isso já se sabe se a app travou o zoom
	window.addEventListener("touchmove", (e) => {
		if (!gesto) return;
		gesto.moves++;
		if (e.cancelable) gesto.cancelaveis++;
		if (e.defaultPrevented) gesto.travados++;
	}, { passive: true });

	const acabar = (e) => {
		if (!gesto || e.touches.length) return;
		const g = gesto;
		gesto = null;
		setTimeout(() => {
			toques.unshift(`${g.max} dedo(s) · ${g.moves} mov · cancel ${g.cancelaveis} · travados ${g.travados} · zoom ${g.zoomInicio}→${r(window.visualViewport?.scale ?? 1)}\n   em ${[...g.alvos].join(", ")}`);
			toques.length = Math.min(toques.length, 4);
			atualizar();
		}, 20);
	};
	window.addEventListener("touchend", acabar, { capture: true, passive: true });
	window.addEventListener("touchcancel", acabar, { capture: true, passive: true });

	function atualizar() {
		const vv = window.visualViewport;
		const html = document.documentElement;
		const balao = document.querySelector(".balao-fechado")?.getBoundingClientRect();
		const ua = navigator.userAgent.match(/(Firefox|SamsungBrowser|Edg|Chrome|Safari)\/[\d.]+/g)?.join(" ") || navigator.userAgent.slice(0, 60);
		const android = navigator.userAgent.match(/Android [\d.]+/)?.[0] || (/Mobile/.test(navigator.userAgent) ? "móvel" : "sem Android");
		quadro.textContent = [
			`DIAGNÓSTICO · ${ua} · ${android}`,
			`ecrã ${screen.width}×${screen.height} · dpr ${r(devicePixelRatio)} · ecrã inteiro: ${document.fullscreenElement ? "sim" : "não"}`,
			`janela ${innerWidth}×${innerHeight} · página ${html.clientWidth} (larga ${html.scrollWidth})`,
			vv ? `visível ${r(vv.width)}×${r(vv.height)} · zoom ${r(vv.scale)} · desvio ${r(vv.offsetLeft)},${r(vv.offsetTop)}` : "visualViewport: não há",
			`viewport: ${document.querySelector('meta[name="viewport"]')?.content || "—"}`,
			`touch-action html: ${getComputedStyle(html).touchAction} · leitura: ${html.classList.contains("pagina-leitura") ? "sim" : "não"}`,
			balao ? `balão: esq ${Math.round(balao.left)} dir ${Math.round(balao.right)} baixo ${Math.round(balao.bottom)}` : "balão: —",
			"últimos gestos:",
			...(toques.length ? toques : ["   (nenhum)"])
		].join("\n");
	}

	atualizar();
	setInterval(atualizar, 500);
	window.visualViewport?.addEventListener("resize", atualizar);
	window.visualViewport?.addEventListener("scroll", atualizar);
	document.addEventListener("fullscreenchange", atualizar);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
	const verDiagnostico = () => {
		try {
			if (/[?&]diagnostico\b/.test(location.hash)) sessionStorage.setItem("diagnostico", "1");
			if (sessionStorage.getItem("diagnostico") === "1") iniciarDiagnostico();
		} catch { /* sem sessionStorage: ignora */ }
	};
	if (document.body) verDiagnostico();
	else document.addEventListener("DOMContentLoaded", verDiagnostico);
	window.addEventListener("hashchange", verDiagnostico);
}
