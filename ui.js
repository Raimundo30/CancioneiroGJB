// ui.js — Peças de ecrã partilhadas por todas as páginas
//   1. Painel lateral e janela (abrirPainel / abrirJanela / criarCaixa)
//   2. Componentes <nav-comp> e <transp-comp>
//   3. Tamanho da letra dos cânticos (um só "resize" para toda a app)
//   4. Pequenas ajudas (datas, QR code)

import { converterAcorde, lerCapo, tonalidade } from "./parser.js";

// =============================================================================
// 1. PAINEL LATERAL E JANELA
// Todos os painéis e janelas da app têm a mesma estrutura e o mesmo comportamento:
//   cabeçalho com título e ✕, corpo com scroll, rodapé opcional com botões;
//   fecham com ✕, com Esc e ao tocar fora; ao mudar de página fecham sozinhos.
//
//   const caixa = abrirJanela({ titulo, conteudo, botoes, aoFechar })
//   caixa.corpo       → elemento do corpo (para pôr ou trocar o conteúdo)
//   caixa.fechar()    → fecha (e tira da página, salvo se foi criada com manter: true)
// =============================================================================

const caixasAbertas = []; // a última é a de cima (Esc fecha essa)
let contadorCaixas = 0;

/**
 * Cria um painel ou janela, ainda fechado.
 * @param {object} opcoes
 * @param {string} opcoes.titulo
 * @param {Node|string} [opcoes.conteudo] - elemento ou HTML (já escapado!)
 * @param {Array<{texto:string, classe?:string, acao:Function, id?:string}>} [opcoes.botoes] - rodapé
 * @param {boolean} [opcoes.lateral] - painel à direita (em vez de janela ao centro)
 * @param {boolean} [opcoes.larga] - janela mais larga (pré-visualização de cânticos)
 * @param {boolean} [opcoes.manter] - ao fechar fica escondida na página (Definições)
 * @param {Node} [opcoes.extraCabecalho] - botões ao lado do título (ex.: transposição)
 * @param {string} [opcoes.id] - id da caixa (para o CSS ou para a encontrar)
 * @param {Function} [opcoes.aoFechar]
 */
export function criarCaixa(opcoes) {
	const {
		titulo = "", conteudo = null, botoes = [], lateral = false, larga = false,
		manter = false, extraCabecalho = null, id = null, aoFechar = null
	} = opcoes;
	const idTitulo = `ui-titulo-${++contadorCaixas}`;

	const fundo = document.createElement("div");
	fundo.className = lateral ? "ui-fundo ui-fundo-lateral" : "ui-fundo";
	fundo.hidden = true;

	const caixa = document.createElement("section");
	caixa.className = `ui-caixa ${lateral ? "ui-lateral" : "ui-janela"}${larga ? " ui-larga" : ""}`;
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

	const controlo = {
		fundo, caixa, corpo, rodape, cabecalho,
		get aberta() { return !fundo.hidden; },
		definirTitulo(texto) { h2.textContent = texto; },
		abrir() {
			if (!fundo.isConnected) document.body.appendChild(fundo);
			if (!fundo.hidden) return controlo;
			focoAnterior = document.activeElement;
			fundo.style.zIndex = String(500 + caixasAbertas.length * 10);
			fundo.hidden = false;
			caixasAbertas.push(controlo);
			// Foco dentro da caixa (teclado e leitores de ecrã); [autofocus] tem prioridade
			(caixa.querySelector("[autofocus]") || caixa).focus({ preventScroll: true });
			return controlo;
		},
		fechar() {
			if (fundo.hidden) return;
			fundo.hidden = true;
			const i = caixasAbertas.indexOf(controlo);
			if (i !== -1) caixasAbertas.splice(i, 1);
			if (!manter) fundo.remove();
			if (focoAnterior?.isConnected) focoAnterior.focus({ preventScroll: true });
			if (aoFechar) aoFechar();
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

/** Fecha todas as caixas abertas (ao mudar de página). */
export function fecharTodas() {
	[...caixasAbertas].reverse().forEach(c => c.fechar());
}

document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && caixasAbertas.length) {
		e.preventDefault();
		caixasAbertas[caixasAbertas.length - 1].fechar();
	}
});
document.addEventListener("pagina-alterada", fecharTodas);

// =============================================================================
// 2. COMPONENTES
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
// 3. TAMANHO DA LETRA
// =============================================================================

/**
 * Ajusta o tamanho da letra de um cântico para que a linha mais longa caiba na largura.
 * @param {HTMLElement} container - o .cantico-letra
 */
export function ajustarTamanhoLetra(container) {
	if (!container) return;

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
		const maxVal = parseFloat(maxStr) || 35;
		novoTamanho = Math.min(novoTamanho, maxVal); // não fica gigante em refrões curtos
		novoTamanho = Math.max(novoTamanho, 5);      // limite mínimo

		container.style.setProperty("--font-size-acorde", novoTamanho + "px");
		container.style.setProperty("--font-size-silaba", novoTamanho + "px");
		container.style.setProperty("--font-size-label", (novoTamanho * 0.8) + "px");
	}
}

/** Ajusta todos os cânticos visíveis (páginas e janelas). Há um só "resize" para toda a app. */
export function ajustarTodasAsLetras() {
	document.querySelectorAll("#app .cantico-letra, .ui-caixa .cantico-letra").forEach(ajustarTamanhoLetra);
}
window.addEventListener("resize", ajustarTodasAsLetras);

// =============================================================================
// 4. PEQUENAS AJUDAS
// =============================================================================

/** "2026-12-25" → "25 de dezembro de 2026" (mes: "long") ou "25/12/2026"… ("short"). "" se não houver data. */
export function dataPorExtenso(data, mes = "long") {
	if (!data) return "";
	return new Date(data + "T00:00:00").toLocaleDateString("pt-PT", { day: "numeric", month: mes, year: "numeric" });
}

/** Endereço da imagem de um QR code para um texto (serviço api.qrserver.com) */
export function urlQRCode(texto, tamanho = 200) {
	return `https://api.qrserver.com/v1/create-qr-code/?size=${tamanho}x${tamanho}&data=${encodeURIComponent(texto)}`;
}
