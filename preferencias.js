// preferencias.js — Preferências deste dispositivo e menu "Mostrar"

export const preferencias = (function () {

	const DEFEITOS = {
		notacao: "anglo",
		idioma: "pt",
		mostrarAcordes: true,	// ← novo, guardado em sessionStorage
		ordemFolhas: "data",	// "data" ou "alfa"
		ocultarCantico: [],		// o que está escondido na página do cântico (menu "Mostrar")
		tema: "auto",			// "auto" (segue o sistema), "claro" ou "escuro"
		tamanhoLetra: null		// null = ajusta à largura; número = px escolhidos (A− A+ ou zoom)
	};

	// --- Preferências globais (localStorage) ---
	function carregar() {
		try {
			const guardado = localStorage.getItem("cancioneiro_prefs");
			return guardado ? { ...DEFEITOS, ...JSON.parse(guardado) } : { ...DEFEITOS };
		} catch {
			return { ...DEFEITOS };
		}
	}

	function guardar(prefs) {
		localStorage.setItem("cancioneiro_prefs", JSON.stringify(prefs));
	}

	let atual = carregar();

	function obter(chave) {
		// mostrarAcordes vive no sessionStorage
		if (chave === "mostrarAcordes") {
			const val = sessionStorage.getItem("mostrarAcordes");
			return val === null ? DEFEITOS.mostrarAcordes : val === "true";
		}
		return atual[chave];
	}

	function definir(chave, valor) {
		if (chave === "mostrarAcordes") {
			// O botão passa "true" ou "false" como string
			const valorBool = valor === true || valor === "true";
			sessionStorage.setItem("mostrarAcordes", String(valorBool));
		} else {
			atual[chave] = valor;
			guardar(atual);
		}
		if (chave === "tema") aplicarTema();
		document.dispatchEvent(new CustomEvent("preferencia-alterada", {
			detail: { chave, valor }
		}));
	}

	// --- Tema: <html data-tema="claro|escuro">; em "Automático" segue o sistema (o index.html faz o mesmo ao abrir) ---
	const sistemaEscuro = typeof window !== "undefined" && window.matchMedia
		? window.matchMedia("(prefers-color-scheme: dark)") : null;

	function aplicarTema() {
		const raiz = typeof document !== "undefined" ? document.documentElement : null;
		if (!raiz) return;
		const tema = atual.tema;
		const escuro = tema === "escuro" || (tema !== "claro" && Boolean(sistemaEscuro?.matches));
		raiz.dataset.tema = escuro ? "escuro" : "claro";
		const meta = document.querySelector('meta[name="theme-color"]');
		if (meta) meta.content = escuro ? "#19120e" : "#fff8f5";
	}
	sistemaEscuro?.addEventListener?.("change", aplicarTema);

	// --- Transposição por cântico (localStorage, chave única por id) ---
	function obterTransposicao(canticoId) {
		const val = localStorage.getItem(`transp_${canticoId}`);
		return val === null ? 0 : parseInt(val, 10);
	}
	
	function alterarTransposicao(canticoId, semitons) {
		const antigaTransp = obterTransposicao(canticoId);
		const novaTransp = (antigaTransp + semitons) % 12;
		
		// O JavaScript não diferencia estritamente 0 de -0 neste contexto, 
		// mas para limparmos corretamente, podemos tratar logo os dois casos:
        if (novaTransp === 0 || novaTransp === -0) {
			resetarTransposicao(canticoId);
			return;
		}

		// Guardar nova transposição e notificar mudanças
		localStorage.setItem(`transp_${canticoId}`, String(novaTransp));
		document.dispatchEvent(new CustomEvent("transposicao-alterada", {
			detail: { canticoId, semitons: novaTransp }
		}));
	}

	// Define a transposição (o componente <transp-comp> dá o valor final, não o passo)
	function definirTransposicao(canticoId, semitons) {
		const valor = (Number(semitons) || 0) % 12;
		if (valor === 0) {
			resetarTransposicao(canticoId);
			return;
		}
		localStorage.setItem(`transp_${canticoId}`, String(valor));
		document.dispatchEvent(new CustomEvent("transposicao-alterada", {
			detail: { canticoId, semitons: valor }
		}));
	}

	function resetarTransposicao(canticoId) {
		localStorage.removeItem(`transp_${canticoId}`);
		document.dispatchEvent(new CustomEvent("transposicao-alterada", {
			detail: { canticoId, semitons: 0 }
		}));
	}

	// --- Capo por cântico (localStorage): só se guarda quando é diferente do capo do cântico ---
	// Devolve null quando não há escolha (usa-se o capo do cântico)
	function obterCapo(canticoId) {
		const val = localStorage.getItem(`capo_${canticoId}`);
		if (val === null) return null;
		const n = parseInt(val, 10);
		return Number.isFinite(n) && n >= 0 && n < 12 ? n : null;
	}

	function definirCapo(canticoId, capo, capoOriginal = 0) {
		const valor = parseInt(capo, 10);
		if (!Number.isFinite(valor) || valor < 0 || valor > 11 || valor === capoOriginal) {
			localStorage.removeItem(`capo_${canticoId}`);
		} else {
			localStorage.setItem(`capo_${canticoId}`, String(valor));
		}
		document.dispatchEvent(new CustomEvent("transposicao-alterada", {
			detail: { canticoId, capo: obterCapo(canticoId) }
		}));
	}

	// Notação e acordes, como o parser os pede para desenhar um cântico
	function opcoesDesenho() {
		return { notacao: obter("notacao"), mostrarAcordes: obter("mostrarAcordes") };
	}

	return {
		obter,
		definir,
		aplicarTema,
		opcoesDesenho,
		obterTransposicao,
		alterarTransposicao,
		definirTransposicao,
		resetarTransposicao,
		obterCapo,
		definirCapo
	};

})();

// -----------------------------------------------------------------------------
// Menu "Mostrar": o que se vê ou esconde na folha e no cântico (além da letra e acordes)
// Esconder é só visual: a página põe classes "ocultar-<opção>" no #app e o style.css esconde.
// -----------------------------------------------------------------------------
export const visibilidade = (function () {

	const OPCOES = {
		folha: [
			["cabecalho", "Data e notas da folha"],
			["momento", "Nome do momento"],
			["titulo", "Nome do cântico"],
			["autor", "Autor"],
			["tom", "Tom"],
			["categorias", "Categorias"],
			["notas", "Notas do cântico na folha"],
			["seccoes", "Etiquetas das secções (Refrão, Estrofe…)"],
			["comentarios", "Comentários do cântico"],
			["abrir", "Botão \u201cAbrir cântico\u201d (\u2197)"]
		],
		cantico: [
			["subtitulo", "Subtítulo"],
			["autor", "Autor"],
			["tom", "Tom"],
			["categorias", "Categorias"],
			["seccoes", "Etiquetas das secções (Refrão, Estrofe…)"],
			["comentarios", "Comentários do cântico"]
		]
	};

	// Numa folha sem predefinição: autor e categorias escondidos (como antes desta opção existir)
	const OCULTAS_FOLHA_POR_OMISSAO = ["autor", "categorias"];

	const TODAS = new Set([...OPCOES.folha, ...OPCOES.cantico].map(([chave]) => chave));

	/** Lista válida, sem repetidos e só com opções conhecidas do tipo ("folha" ou "cantico") */
	function normalizar(lista, tipo) {
		if (!Array.isArray(lista)) return null;
		const validas = new Set(OPCOES[tipo].map(([chave]) => chave));
		return [...new Set(lista.filter(chave => validas.has(chave)))];
	}

	function limpar() {
		const app = document.getElementById("app");
		if (!app) return;
		[...app.classList].filter(c => c.startsWith("ocultar-")).forEach(c => app.classList.remove(c));
	}

	function aplicar(lista) {
		limpar();
		const app = document.getElementById("app");
		if (!app) return;
		(lista || []).forEach(chave => { if (TODAS.has(chave)) app.classList.add(`ocultar-${chave}`); });
	}

	return { OPCOES, OCULTAS_FOLHA_POR_OMISSAO, normalizar, aplicar, limpar };
})();