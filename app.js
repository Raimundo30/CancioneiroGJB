// app.js — Lógica da página principal (lista de cânticos)

async function renderHome() {
	const app = document.getElementById("app");
	if (!app) return;
	
	app.innerHTML = `
		<header class="header-grid">
		<h1>Cancioneiro</h1>
		<button id="btn-definicoes" title="Definições" class="btn-header btn-normal">⚙</button>
		</header>
	
		<main>
		<div id="seccao-de-folhas">
			<div id="header-folhas">
			<h2>Folhas de Cânticos</h2>
			<div class="btn-main btn-normal">
				<button id="btn-nova-folha" title="Nova folha">+</button>
				<button id="btn-ordem-data" class="btn-texto opcao-toggle">Por data</button>
				<button id="btn-ordem-alfa" class="btn-texto opcao-toggle">A-Z</button>
			</div>
			</div>
			<div id="container-folhas"></div>
		</div>
	
		<div id="seccao-pesquisa">
			<div id="header-pesquisa">
			<h2>Pesquisa de cânticos</h2>
			</div>
			<div id="container-pesquisa"></div>
		</div>
		</main>
	`;
	
	await initHome();
}
	
async function initHome() {
	const sinal = window.Cancioneiro.sinalPagina();
	const todosCanticos = await carregarCanticos();
	if (sinal.aborted) return; // já se mudou de página
	ordemAtual = Cancioneiro.preferencias.obter("ordemFolhas") || "data";
	
	// Renderiza as folhas na página principal
	renderizarFolhasMain();
	
	const pesquisa = new Cancioneiro.Pesquisa(
		"container-pesquisa",
		todosCanticos,
		(cantico) => {
		navigate("/cantico", { id: cantico.id });
		}
	);
	
	// Escuta mudanças nas preferências
	document.addEventListener("preferencia-alterada", () => {
		pesquisa.renderizarLista();
	}, { signal: sinal });

	// Ao entrar/sair de admin, só recarrega a lista
	// (renderizarFolhasMain voltaria a ligar os botões e duplicaria os cliques)
	document.addEventListener("admin-alterado", () => {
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


/* -----------------------------------------------------------------------------
 * Carrega o índice de cânticos
 * ----------------------------------------------------------------------------- */

async function carregarCanticos() {
	return await window.Cancioneiro.dbApi.carregarIndice();
}

/* ------------------------------------------------------------------------------
 * SECÇÃO 2: Secção de folhas na página principal
 * ----------------------------------------------------------------------------- */
let ordemAtual = "data"; // "data" ou "alfa", controlado pelos botões de ordenação
let folhasEmMemoria = null; // Guarda os dados para não repetir pedidos à base de dados

function ordenarFolhas(folhas) {
	if (ordemAtual === "data") {
		return [...folhas].sort((a, b) => {
			if (!a.data && !b.data) return 0;
			if (!a.data) return 1;
			if (!b.data) return -1;
			return b.data.localeCompare(a.data); // mais recente primeiro
		});
	}
	
	 // Por defeito / Alfa: Ordem alfabética
	return [...folhas].sort((a, b) => {
		return (a.titulo || "").localeCompare((b.titulo || ""), "pt");
	});
}

async function carregarFolhas() {
	const container = document.getElementById("container-folhas");
	if (!container) return;

	container.innerHTML = "<p class='pesquisa-vazio'>A carregar folhas...</p>";

	try {
		const folhasLocal = window.Cancioneiro.folhas.listar();

		// Obter folhas privadas (locais)
		const privadas = folhasLocal.privada;

		const dbApi = window.Cancioneiro.dbApi;
		let partilhadas = [];
		let publicas = [];

		if (dbApi.isAdminAuthenticated()) {
			// Admin: vê todas as folhas remotas
			const todas = await dbApi.listarTodasFolhas();
			partilhadas = todas.filter(f => f.tipo === "partilhada");
			publicas = todas.filter(f => f.tipo === "publica");
		} else {
			// Partilhadas: só as que este dispositivo já abriu (pelo link)
			partilhadas = await dbApi.listarFolhaPartilhada(window.Cancioneiro.folhas.listar().partilhada);
			// Públicas: todas
			publicas = await dbApi.listarFolhasPublicas();
		}

		// Guardar na memória
		folhasEmMemoria = [...partilhadas, ...publicas, ...privadas];

		atualizarLista();
	} catch (error) {
		console.error("Erro ao carregar folhas:", error);
		const container = document.getElementById("container-folhas");
		if (container) {
			container.innerHTML = "<p class='pesquisa-vazio'>Erro ao carregar folhas. Verifique as permissões da base de dados.</p>";
		}
	}
}

function atualizarLista() {
	const container = document.getElementById("container-folhas");
	if (!container || !folhasEmMemoria) return;

	const folhas = ordenarFolhas(folhasEmMemoria);

	container.innerHTML = ""; // Limpa a mensagem de carregamento ou lista anterior

	if (folhas.length === 0) {
		container.innerHTML = "<p class='pesquisa-vazio'>Ainda não há folhas criadas.</p>";
		return;
	}

	const lista = document.createElement("ul");
	lista.className = "pesquisa-lista"; 

	for (const folha of folhas) {
		const dataFormatada = folha.data
			? new Date(folha.data + "T00:00:00").toLocaleDateString("pt-PT", {
					day: "numeric", month: "short", year: "numeric"
				})
			: "Sem data";

		const iconeFolha = folha.tipo === "publica" ? " 🌐"
			: folha.tipo === "partilhada" ? " 🔗"
			: folha.tipo === "privada" ? " 📝"
			: "";

		const li = document.createElement("li");
		li.className = "pesquisa-item";

		const listarPartilhadasLocal = window.Cancioneiro.folhas.listar().partilhada || [];
		const mostrarBotaoAdicionar = folha.tipo === "partilhada"  &&
								window.Cancioneiro.dbApi.isAdminAuthenticated() &&
								!listarPartilhadasLocal.includes(folha.id);
		const mostrarBotaoRemover = folha.tipo === "partilhada" &&
								listarPartilhadasLocal.includes(folha.id);

		li.innerHTML = `
			<div class="pesquisa-info">
				<span class="pesquisa-titulo">${escaparHtml(folha.titulo)}${iconeFolha}</span>
				<span class="pesquisa-meta">${escaparHtml(dataFormatada)}</span>
			</div>
			${mostrarBotaoAdicionar ? `
				<button class="btn-secundario btn-adicionar-folha">Adicionar</button>
			` : ""}
			${mostrarBotaoRemover ? `
				<button class="btn-secundario btn-remover-folha">Remover</button>
			` : ""}
		`;

		if (mostrarBotaoAdicionar) {
			const btnAdicionar = li.querySelector(".btn-adicionar-folha");
			btnAdicionar.addEventListener("click", async (e) => {
				e.stopPropagation();

				// Recarrega a lista mais recente e guarda o novo array
				const listaAtual = Cancioneiro.folhas.listar()?.partilhada || [];
				if (!listaAtual.includes(folha.id)) {
					const novaLista = [...listaAtual, folha.id];
					localStorage.setItem(
						Cancioneiro.folhas.KEY_PARTILHADAS, 
						JSON.stringify(novaLista)
					);
					
					alert("Folha adicionada à sua lista de folhas partilhadas.");
					
					// Remove o botão da interface após adicionar
					btnAdicionar.remove(); 

					// Atualiza a lista de folhas em memória e re-renderiza
					atualizarLista();
				}
			});
		}
		if (mostrarBotaoRemover) {
			const btnRemover = li.querySelector(".btn-remover-folha");
			btnRemover.addEventListener("click", async (e) => {
				e.stopPropagation();

				// Recarrega a lista mais recente e guarda o novo array
				const listaAtual = Cancioneiro.folhas.listar()?.partilhada || [];
				if (listaAtual.includes(folha.id)) {
					const novaLista = listaAtual.filter((id) => id !== folha.id);
					localStorage.setItem(
						Cancioneiro.folhas.KEY_PARTILHADAS, 
						JSON.stringify(novaLista)
					);

					alert("Folha removida da sua lista de folhas partilhadas.");

					// Remove o botão da interface após remover
					btnRemover.remove();

					// Se não for admin, remove da memória local filtrando o ID (ou f.id consoante a estrutura)
					if (!window.Cancioneiro.dbApi.isAdminAuthenticated()) {
						folhasEmMemoria = folhasEmMemoria.filter(item => (item.id || item) !== folha.id);
					}

					// Atualiza a lista de folhas na interface
					atualizarLista();
				}
			});
		}

		// Clique na folha → abre a folha
		li.addEventListener("click", () => {
			navigate("/folha", { id: folha.id });
		});

		lista.appendChild(li);
	}
	
	container.appendChild(lista);
}

function renderizarFolhasMain() {
	// Botão de nova folha
	const btnNova = document.getElementById("btn-nova-folha");
	if (btnNova) {
		btnNova.addEventListener("click", () => {
			const novaFolha = Cancioneiro.folhas.criar("Nova folha", "", "");
			if (!novaFolha) return; // sem espaço: o aviso já foi mostrado
			novaFolha.tipo = "privada"; // Garantir que é privada
			navigate("/editor-folha", { id: novaFolha.id });
		});
	}

	// Botões de ordenação
	const btnData = document.getElementById("btn-ordem-data");
	const btnAlfa = document.getElementById("btn-ordem-alfa");

	if (btnData && btnAlfa) {
		btnData.addEventListener("click", () => {
			ordemAtual = "data";
			btnData.classList.add("ativo");
			btnAlfa.classList.remove("ativo");
			atualizarLista(); // Apenas reordena e desenha
		});

		btnAlfa.addEventListener("click", () => {
			ordemAtual = "alfa";
			btnAlfa.classList.add("ativo");
			btnData.classList.remove("ativo");
			atualizarLista(); // Apenas reordena e desenha
		});
		
		// Atualiza o estado inicial dos botões consoante a ordem atual
		if (ordemAtual === "data") {
			btnData.classList.add("ativo");
		} else {
			btnAlfa.classList.add("ativo");
		}
	}

	// Executa a chamada à base de dados na primeira vez
	carregarFolhas();
}