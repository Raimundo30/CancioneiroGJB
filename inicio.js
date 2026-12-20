// inicio.js — Página inicial (fase 6a): pesquisa em cima, folhas, e a lista dos cânticos
//   Barra: "Cancioneiro" · ⋮
//   Botões flutuantes: ＋ Nova folha; ＋ Novo cântico (só para o admin)
//   Enquanto se pesquisa, as folhas saem da frente (fica só a lista dos cânticos)

import { navigate, sinalPagina } from "./router.js";
import { dbApi } from "./db-init.js";
import * as folhas from "./folhas.js";
import { preferencias } from "./preferencias.js";
import { escaparHtml } from "./parser.js";
import { dataPorExtenso, mostrarEstado, notificar } from "./ui.js";
import { Pesquisa } from "./pesquisa.js";

export async function renderHome() {
	const app = document.getElementById("app");
	if (!app) return;

	document.title = "Cancioneiro";
	app.innerHTML = `
		<header class="barra barra-grande">
			<div class="barra-titulo"><h1>Cancioneiro</h1></div>
			<button type="button" class="icone" id="btn-menu" title="Menu" aria-haspopup="dialog">⋮</button>
		</header>
		<main class="inicio" id="container-pesquisa"></main>
		<button type="button" class="fab secundario admin oculto" id="btn-novo-cantico">＋ Novo cântico</button>
		<button type="button" class="fab" id="btn-nova-folha">＋ Nova folha</button>
	`;
	mostrarEstado(document.getElementById("container-pesquisa"), { tipo: "carregar" });
	ligarBotoes();
	atualizarAdmin();

	await initHome();
}

async function initHome() {
	const sinal = sinalPagina();
	const contentor = document.getElementById("container-pesquisa");

	let todosCanticos;
	try {
		todosCanticos = await dbApi.carregarIndice();
	} catch (erro) {
		console.error("Erro ao carregar os cânticos:", erro);
		if (sinal.aborted) return;
		mostrarEstado(contentor, { tipo: "erro", titulo: "Não foi possível carregar os cânticos", acoes: [{ texto: "Tentar outra vez", acao: () => renderHome() }] });
		return;
	}
	if (sinal.aborted) return; // já se mudou de página
	ordemAtual = preferencias.obter("ordemFolhas") === "alfa" ? "alfa" : "data";

	// As folhas ficam entre a pesquisa e a lista dos cânticos
	const seccaoFolhas = document.createElement("section");
	seccaoFolhas.id = "seccao-de-folhas";
	seccaoFolhas.innerHTML = `
		<div class="inicio-seccao">
			<span>Folhas</span>
			<div class="segmentado" role="group" aria-label="Ordenar folhas">
				<button type="button" data-ordem="data">Data</button>
				<button type="button" data-ordem="alfa">A-Z</button>
			</div>
		</div>
		<div id="container-folhas"></div>
		<div class="inicio-seccao"><span>Cânticos</span><small>${todosCanticos.length}</small></div>
	`;
	contentor.replaceChildren();

	const pesquisa = new Pesquisa(
		contentor,
		todosCanticos,
		(cantico) => navigate("/cantico", { id: cantico.id }),
		{
			antesDaLista: seccaoFolhas,
			// A pesquisar: só a lista dos cânticos
			aoFiltrar: (ativo) => {
				seccaoFolhas.querySelectorAll("#container-folhas, .inicio-seccao:first-child").forEach(e => { e.hidden = ativo; });
			}
		}
	);

	seccaoFolhas.querySelectorAll("[data-ordem]").forEach(b => b.addEventListener("click", () => {
		ordemAtual = b.dataset.ordem;
		preferencias.definir("ordemFolhas", ordemAtual);
		atualizarLista();
	}));

	carregarFolhas();

	// Notação (tons na lista)
	document.addEventListener("preferencia-alterada", (e) => {
		if (e.detail?.chave === "notacao") pesquisa.renderizarLista();
	}, { signal: sinal });

	// Ao entrar/sair de admin: as folhas partilhadas que o admin vê e o botão "Novo cântico"
	document.addEventListener("admin-alterado", () => {
		atualizarAdmin();
		carregarFolhas();
	}, { signal: sinal });

	// O menu (importar, restaurar da reciclagem…) avisa quando as folhas mudam
	document.addEventListener("folhas-alteradas", () => {
		carregarFolhas();
	}, { signal: sinal });

	// Google Analytics: envia evento de page_view
	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: window.location.pathname,
			page_title: document.title,
			page_type: 'home'
		});
	}
}

function ligarBotoes() {
	document.getElementById("btn-nova-folha")?.addEventListener("click", () => {
		const novaFolha = folhas.criarPrivada("Nova folha", "", "");
		if (!novaFolha) return; // sem espaço: o aviso já foi mostrado
		navigate("/editor-folha", { id: novaFolha.id });
	});
	document.getElementById("btn-novo-cantico")?.addEventListener("click", () => {
		if (dbApi.isAdminAuthenticated()) navigate("/editor-cantico");
	});
}

function atualizarAdmin() {
	document.querySelectorAll("#app .admin").forEach(e => e.classList.toggle("oculto", !dbApi.isAdminAuthenticated()));
}

/* ------------------------------------------------------------------------------
 * Folhas
 * ----------------------------------------------------------------------------- */
let ordemAtual = "data"; // "data" ou "alfa"
let folhasEmMemoria = null; // Guarda os dados para não repetir pedidos à base de dados

const TIPOS = {
	publica: { marca: "★", nome: "Pública" },
	partilhada: { marca: "⇄", nome: "Partilhada" },
	privada: { marca: "●", nome: "Privada" }
};

function ordenarFolhas(lista) {
	if (ordemAtual === "data") {
		return [...lista].sort((a, b) => {
			if (!a.data && !b.data) return 0;
			if (!a.data) return 1;
			if (!b.data) return -1;
			return b.data.localeCompare(a.data); // mais recente primeiro
		});
	}
	// Alfa: ordem alfabética
	return [...lista].sort((a, b) => (a.titulo || "").localeCompare((b.titulo || ""), "pt"));
}

async function carregarFolhas() {
	const container = document.getElementById("container-folhas");
	if (!container) return;

	if (!folhasEmMemoria) container.innerHTML = `<p class="inicio-vazio">A carregar folhas…</p>`;

	try {
		folhasEmMemoria = await folhas.listarParaInicio();
		atualizarLista();
	} catch (error) {
		console.error("Erro ao carregar folhas:", error);
		const c = document.getElementById("container-folhas");
		if (c) {
			c.innerHTML = `<p class="inicio-vazio">${navigator.onLine === false
				? "Sem ligação: só aparecem as folhas deste dispositivo quando houver rede."
				: "Não foi possível carregar as folhas."}</p>`;
		}
	}
}

function atualizarLista() {
	const container = document.getElementById("container-folhas");
	if (!container || !folhasEmMemoria) return;

	document.querySelectorAll("#seccao-de-folhas [data-ordem]").forEach(b =>
		b.setAttribute("aria-pressed", String(b.dataset.ordem === ordemAtual)));

	const ordenadas = ordenarFolhas(folhasEmMemoria);
	container.innerHTML = "";

	if (ordenadas.length === 0) {
		container.innerHTML = `<p class="inicio-vazio">Ainda não há folhas. Use ＋ Nova folha para criar uma.</p>`;
		return;
	}

	const lista = document.createElement("ul");
	lista.className = "lista-folhas";
	const lembradas = folhas.partilhadasLembradas();

	for (const folha of ordenadas) {
		const tipo = TIPOS[folha.tipo] || { marca: "•", nome: "" };
		const n = Array.isArray(folha.momentos) ? folha.momentos.reduce((s, m) => s + (m.canticos?.length || 0), 0) : null;
		const meta = [
			tipo.nome,
			dataPorExtenso(folha.data, "short") || "Sem data",
			n ? `${n} ${n === 1 ? "cântico" : "cânticos"}` : ""
		].filter(Boolean).join(" · ");

		// Partilhadas: o admin pode juntá-las à lista deste dispositivo; quem as tem pode tirá-las
		const podeAdicionar = folha.tipo === "partilhada" && dbApi.isAdminAuthenticated() && !lembradas.includes(folha.id);
		const podeRemover = folha.tipo === "partilhada" && lembradas.includes(folha.id);

		const li = document.createElement("li");
		li.className = "folha-linha";
		li.tabIndex = 0;
		li.setAttribute("role", "link");
		li.innerHTML = `
			<span class="folha-marca" aria-hidden="true">${tipo.marca}</span>
			<div class="folha-linha-texto">
				<div class="folha-linha-titulo">${escaparHtml(folha.titulo)}</div>
				<div class="folha-linha-meta">${escaparHtml(meta)}</div>
			</div>
			${podeAdicionar ? `<button type="button" class="btn-secundario" data-acao="adicionar" title="Mostrar sempre neste dispositivo">Adicionar</button>` : ""}
			${podeRemover ? `<button type="button" class="btn-secundario" data-acao="remover" title="Deixar de mostrar neste dispositivo">Tirar</button>` : ""}
		`;

		li.querySelector('[data-acao="adicionar"]')?.addEventListener("click", (e) => {
			e.stopPropagation();
			folhas.lembrarPartilhada(folha.id);
			notificar("Folha adicionada à lista deste dispositivo");
			atualizarLista();
		});
		li.querySelector('[data-acao="remover"]')?.addEventListener("click", (e) => {
			e.stopPropagation();
			folhas.esquecerPartilhada(folha.id);
			notificar("Folha tirada da lista deste dispositivo");
			if (!dbApi.isAdminAuthenticated()) {
				folhasEmMemoria = folhasEmMemoria.filter(item => (item.id || item) !== folha.id);
			}
			atualizarLista();
		});

		const abrir = () => navigate("/folha", { id: folha.id });
		li.addEventListener("click", abrir);
		li.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === li) abrir(); });
		lista.appendChild(li);
	}

	container.appendChild(lista);
}
