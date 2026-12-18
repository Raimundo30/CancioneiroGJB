// Router.js

function getRoute() {
	const hash = location.hash || "#/";
	const [path, query = ""] = hash.replace(/^#/, "").split("?");
	return {
		path: path || "/",
		params: new URLSearchParams(query)
	};
}
	
function navigate(path, params = {}) {
	const query = new URLSearchParams(params).toString();
	location.hash = `#${path}${query ? `?${query}` : ""}`;
}

function resolveRoute() {
	const { path, params } = getRoute();
	const id = params.get("id");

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
}

// -----------------------------------------------------------------------------
// Proteção de alterações por gravar
// Uma página com alterações por gravar regista uma função que diz se há alterações:
//   window.Cancioneiro.protegerSaida(() => true/false)
// Ao mudar de página (links, "Voltar", botão recuar do browser) ou ao fechar o separador,
// pede-se confirmação. A proteção é retirada sempre que se muda de página.
// -----------------------------------------------------------------------------

window.Cancioneiro = window.Cancioneiro || {};
let _haAlteracoesPorGravar = null;
let _hashAtual = location.hash;

window.Cancioneiro.protegerSaida = function (funcao) {
	_haAlteracoesPorGravar = typeof funcao === "function" ? funcao : null;
};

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

window.addEventListener("DOMContentLoaded", () => {
	_hashAtual = location.hash;
	resolveRoute();
	window.addEventListener("hashchange", aoMudarHash);
});