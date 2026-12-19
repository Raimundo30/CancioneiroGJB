// router.js — Rotas por hash (#/, #/folha, #/cantico, #/editor-folha, #/editor-cantico)
// É o único script do index.html: importa as páginas, e cada ficheiro importa o que usa.

import { visibilidade } from "./preferencias.js";
import { renderHome } from "./inicio.js";
import { renderFolha } from "./folha.js";
import { renderCantico } from "./cantico.js";
import { renderEditorFolha } from "./editor-folha.js";
import { renderEditorCantico } from "./editor-cantico.js";
import "./painel.js"; // painel de definições (liga-se sozinho)

export function getRoute() {
	const hash = location.hash || "#/";
	const [path, query = ""] = hash.replace(/^#/, "").split("?");
	return {
		path: path || "/",
		params: new URLSearchParams(query)
	};
}
	
export function navigate(path, params = {}) {
	const query = new URLSearchParams(params).toString();
	location.hash = `#${path}${query ? `?${query}` : ""}`;
}

// -----------------------------------------------------------------------------
// Eventos de cada página
// Cada página regista os seus eventos no document/window com o sinal da página:
//   document.addEventListener("...", fn, { signal: sinalPagina() })
// Ao mudar de página o sinal é cancelado e esses eventos saem todos sozinhos.
// As páginas guardam o sinal logo no início e, depois de cada espera (rede),
// param se ele já tiver sido cancelado (o utilizador já mudou de página).
// -----------------------------------------------------------------------------

let _controladorPagina = new AbortController();

export function sinalPagina() {
	return _controladorPagina.signal;
}

function resolveRoute() {
	const { path, params } = getRoute();
	const id = params.get("id");

	_controladorPagina.abort();
	_controladorPagina = new AbortController();
	// O que estava escondido na página anterior (menu "Mostrar") não passa para a seguinte
	visibilidade.limpar();

	switch (path) {
		case "/":
			renderHome();
			break;

		case "/folha":
			renderFolha(id);
			break;

		case "/cantico":
			renderCantico(id);
			break;

		case "/editor-folha":
			renderEditorFolha(id);
			break;

		case "/editor-cantico":
			renderEditorCantico(id);
			break;

		default:
			renderHome();
	}

	// O painel de definições ajusta-se à página nova
	document.dispatchEvent(new CustomEvent("pagina-alterada", { detail: { path } }));
}

// -----------------------------------------------------------------------------
// Proteção de alterações por gravar
// Uma página com alterações por gravar regista uma função que diz se há alterações:
//   protegerSaida(() => true/false)
// Ao mudar de página (links, "Voltar", botão recuar do browser) ou ao fechar o separador,
// pede-se confirmação. A proteção é retirada sempre que se muda de página.
// -----------------------------------------------------------------------------

let _haAlteracoesPorGravar = null;
let _hashAtual = location.hash;

export function protegerSaida(funcao) {
	_haAlteracoesPorGravar = typeof funcao === "function" ? funcao : null;
}

function haAlteracoesPorGravar() {
	try {
		return Boolean(_haAlteracoesPorGravar && _haAlteracoesPorGravar());
	} catch {
		return false;
	}
}

function aoMudarHash() {
	if (location.hash === _hashAtual) return;
	if (haAlteracoesPorGravar() &&
		!confirm("Tem alterações por gravar. Sair mesmo assim? As alterações perdem-se.")) {
		// Fica na página: repõe o endereço anterior sem voltar a desenhar a página
		history.pushState(null, "", _hashAtual || "#/");
		return;
	}
	_hashAtual = location.hash;
	_haAlteracoesPorGravar = null;
	resolveRoute();
}

window.addEventListener("beforeunload", (e) => {
	if (haAlteracoesPorGravar()) {
		e.preventDefault();
		e.returnValue = "";
	}
});

// Os módulos correm antes do DOMContentLoaded, mas por segurança aceita-se os dois casos
function arrancar() {
	_hashAtual = location.hash;
	resolveRoute();
	window.addEventListener("hashchange", aoMudarHash);
}
if (document.readyState === "loading") {
	window.addEventListener("DOMContentLoaded", arrancar, { once: true });
} else {
	arrancar();
}