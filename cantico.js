// cantico.js — Lógica da página de visualização de um cântico

async function renderCantico(canticoIdParam) {
	const app = document.getElementById("app");
	if (!app) return;

	const { params } = getRoute();
	const canticoId = canticoIdParam || params.get("id");

	// O índice (painel lateral) é criado de novo em cada página de cântico
	document.getElementById("painel-indice")?.remove();
	document.getElementById("overlay-indice")?.remove();
	
	app.innerHTML = `
		<header class="header-grid">
			<div class="header-info">
				<button id="btn-voltar" class="btn-transparente btn-voltar">← Voltar</button>
				
				<h1 id="cantico-titulo">A carregar...</h1>
				<h2 id="cantico-subtitulo"></h2>
				
				<div id="cantico-meta">
					<span id="cantico-autor"></span>
					<span id="cantico-tom"></span>
					<span id="cantico-categorias"></span>					
				</div>
			</div>

			<div class="btn-header btn-normal">
				<button id="btn-definicoes" title="Definições">⚙</button>
				<button id="btn-exportar-cantico" title="Exportar cântico">⤓</button>
				<button id="btn-partilhar-cantico" title="Partilhar cântico">➦</button>
				<button id="btn-editar-cantico" title="Editar cântico" class="admin oculto">✎</button>
				<nav-comp id="nav-comp"></nav-comp>
			</div>
		</header>

		<main id="cantico-conteudo">
			<div class="btn-main btn-normal">
				<!-- Componente de transposição -->
				<transp-comp id="transp-comp" class="transp-comp oculto"></transp-comp>
			</div>
			<div id="cantico-letra"> <!-- Preenchido pelo cantico.js --> </div>
		</main>
	`;

	await initCantico(canticoId);
}

async function initCantico(canticoIdParam) {
	const sinal = window.Cancioneiro.sinalPagina();
	// Lê o id do cântico da URL (ex: cantico?id=001)
	const { params } = getRoute();
	const canticoId = canticoIdParam || params.get("id");

	if (!canticoId) {
		document.getElementById("cantico-titulo").textContent = "Cântico não encontrado.";
		return;
	}

	// Carrega o índice do Firestore
	const indice = await window.Cancioneiro.dbApi.carregarIndice();
	if (sinal.aborted) return; // já se mudou de página
	const meta   = indice.find(c => c.id === canticoId);

	if (!meta) {
		document.getElementById("cantico-titulo").textContent = "Cântico não encontrado.";
		return;
	}

	// Carrega os detalhes do cântico do Firestore
	const docData = await window.Cancioneiro.dbApi.carregarCantico(canticoId);
	if (sinal.aborted) return;
	if (!docData) {
		document.getElementById("cantico-titulo").textContent = "Erro ao carregar ficheiro.";
		return;
	}

	// Faz parse
	const dadosCantico = Cancioneiro.parser.parseChordPro(docData.conteudoChordPro);
	const tomOriginal  = dadosCantico.meta.key || meta.tom;

	aplicarVisibilidadeCantico();
	preencheHeader(dadosCantico, meta, tomOriginal);
	registaEventos(canticoId, indice);

	// Renderiza a letra pela primeira vez
	atualizaCantico(dadosCantico, canticoId, tomOriginal);

	// Re-renderiza quando a preferência de mostrarAcordes, a notação ou o que se vê é alterado
	document.addEventListener("preferencia-alterada", () => {
		aplicarVisibilidadeCantico();
		atualizaCantico(dadosCantico, canticoId, tomOriginal);
		preencheHeader(dadosCantico, meta, tomOriginal);
	}, { signal: sinal });

	// Re-renderiza quando a transposição é alterada
	document.addEventListener("transposicao-alterada", () => {
		atualizaCantico(dadosCantico, canticoId, tomOriginal);
	}, { signal: sinal });

	// Botão voltar
	document.getElementById("btn-voltar").addEventListener("click", () => {
		navigate("/");
	});

	// Google Analytics: envia evento de page_view depois de carregar dados
	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/cantico?id=${canticoId}`,
			page_title: document.title,
			cantico_id: canticoId,
			cantico_titulo: dadosCantico.meta.title || meta.titulo
		});
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 2: Renderização da letra
// -----------------------------------------------------------------------------

/**
 * Renderiza o cântico completo no elemento #cantico-letra.
 *
 * @param {object} dadosCantico - Resultado do parseChordPro()
 * @param {string} canticoId
 */
function atualizaCantico(dadosCantico, canticoId, tomOriginal) {
	const container = document.getElementById("cantico-letra");
    if (!container) return; // Página já não está ativa / DOM removido

	const mostrarAcordes = Cancioneiro.preferencias.obter("mostrarAcordes");
	const notacao        = Cancioneiro.preferencias.obter("notacao");
	const semitons       = Cancioneiro.preferencias.obterTransposicao(canticoId);

	// Renderiza transposição
	const tomApresentado = notacao === "latino"
		? Cancioneiro.parser.converterAcorde(transporAcorde(tomOriginal, semitons), "latino")
		: transporAcorde(tomOriginal, semitons);
	const transp = document.getElementById("transp-comp");
	if (!transp) return;
	if (mostrarAcordes) {
		transp.classList.remove("oculto");
		const transpValor = transp.querySelector(".spn-transp-valor");
		if (transpValor) {
			transpValor.textContent = `${tomApresentado}`;
		}
	} else {
		transp.classList.add("oculto");
	}

	// Renderiza botão de Reset
	const btnReset = transp?.querySelector(".btn-transp-reset");
	if (btnReset) btnReset.disabled = semitons === 0;

	// Renderiza cântico
	container.innerHTML = renderizarCantico(dadosCantico, semitons);
	
	// Executa depois de renderizar (o "resize" é um só para toda a app: ver parser.js)
	requestAnimationFrame(() => ajustarTamanhoLetra(container));
}

// O que se vê na página do cântico (menu "Mostrar"): uma escolha para todos os cânticos
function aplicarVisibilidadeCantico() {
	const ocultar = Cancioneiro.visibilidade.normalizar(
		Cancioneiro.preferencias.obter("ocultarCantico"), "cantico") || [];
	Cancioneiro.visibilidade.aplicar(ocultar);
	return ocultar;
}

// -----------------------------------------------------------------------------
// SECÇÃO 3: funções de inicialização e eventos
// -----------------------------------------------------------------------------

function registaEventos(canticoId, indice) {
	const currentIndex = indice.findIndex(c => c.id === canticoId);

	// Navegação
	const nav = document.getElementById("nav-comp");
	requestAnimationFrame(() => {
		const btnAnterior  = nav?.querySelector("button#btn-anterior");
		const btnSeguinte  = nav?.querySelector("button#btn-seguinte");
		const btnIndice    = nav?.querySelector("button#btn-indice");

		if (!btnAnterior || !btnSeguinte || !btnIndice) return;

		// Botão Anterior
		if (currentIndex <= 0) {
			btnAnterior.disabled = true;
		} else {
			btnAnterior.addEventListener("click", () => {
			const prevId = indice[currentIndex - 1].id;
			navigate("/cantico", { id: prevId });
			});
		}
		
		// Botão Seguinte
		if (currentIndex === -1 || currentIndex >= indice.length - 1) {
			btnSeguinte.disabled = true;
		} else {
			btnSeguinte.addEventListener("click", () => {
				const nextId = indice[currentIndex + 1].id;
				navigate("/cantico", { id: nextId });
			});
		}

		// Botão Índice
		btnIndice.addEventListener("click", () => {
			let painelIndice = document.getElementById("painel-indice");
			let overlayIndice = document.getElementById("overlay-indice");
			
			// Criar o painel caso ele ainda não exista na página
			if (!painelIndice) {
				overlayIndice = document.createElement("div");
				overlayIndice.id = "overlay-indice";
				overlayIndice.className = "overlay";
				overlayIndice.style = `
					display: none; 
					position: fixed; 
					inset: 0; 
					background: rgba(0,0,0,0.5); /* Se preferires invisível, mete transparent */
					z-index: 150;
				`;
				document.body.appendChild(overlayIndice);

				painelIndice = document.createElement("div");
				painelIndice.id = "painel-indice";
				painelIndice.className = "painel-fechado";

				// Criar o conteúdo e listar os cânticos 
				painelIndice.innerHTML = `
					<div id="painel-indice-interior" style="display: flex; flex-direction: column; height: 100%; padding: 1.5rem;">
						
						<!-- CABEÇALHO (sempre fixo no topo) -->
						<div id="painel-indice-cabecalho" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-shrink: 0;">
							<h2 style="margin: 0;">Índice</h2>
							<button id="btn-fechar-indice" style="background: none; border: none; font-size: 1.2rem; cursor: pointer; color: var(--cor-contorno);">✕</button>
						</div>

						<div id="painel-indice-pesquisa" style="flex-grow: 1; display: flex; flex-direction: column; overflow: hidden;"></div>
					</div>
				`;

				document.body.appendChild(painelIndice);
				
				// Inicializar pesquisa
				const pesquisaIndice = new Cancioneiro.Pesquisa(
					"painel-indice-pesquisa", 
					indice, 
					(cantico) => {
						navigate("/cantico", { id: cantico.id });
					}
				);

				// Fechar painel
				function fecharPainel() {
					painelIndice.classList.remove("painel-aberto");
					painelIndice.classList.add("painel-fechado");
					overlayIndice.style.display = "none";
				}

				document.getElementById("btn-fechar-indice").addEventListener("click", fecharPainel);

				overlayIndice.addEventListener("click", (e) => {
					if (e.target === overlayIndice) fecharPainel();
				});
			}

			// Ao clicar no botão índice, abrimos o painel
			overlayIndice.style.display = "block";
			painelIndice.classList.remove("painel-fechado");
			painelIndice.classList.add("painel-aberto");

			const itemAtual = document.getElementById("pesquisa-item-" + canticoId);
			if (itemAtual) {
				itemAtual.classList.add("cantico-atual");
				itemAtual.scrollIntoView({ behavior: 'instant', block: 'center' });
			}
		});
	});

	// Transposição
	const transpComp = document.getElementById("transp-comp");
	requestAnimationFrame(() => {
		const btnTranspMais = transpComp?.querySelector(".btn-transp-mais");
		const btnTranspMenos = transpComp?.querySelector(".btn-transp-menos");
		const btnTranspReset = transpComp?.querySelector(".btn-transp-reset");

		if (!btnTranspMais || !btnTranspMenos || !btnTranspReset) return;
	
		btnTranspMais.addEventListener("click", () => {
			Cancioneiro.preferencias.alterarTransposicao(canticoId, + 1);
		});
		btnTranspMenos.addEventListener("click", () => {
			Cancioneiro.preferencias.alterarTransposicao(canticoId, - 1);
		});
		btnTranspReset.addEventListener("click", () => {
			Cancioneiro.preferencias.resetarTransposicao(canticoId);
		});
	});

	// Editar cântico
	const btnEditar = document.getElementById("btn-editar-cantico");
	if (btnEditar) {
		btnEditar.addEventListener("click", async () => {
            const auth = await window.Cancioneiro.dbApi.isAdminAuthenticated();
			if (auth) {
				navigate("/editor-cantico", { id: canticoId });
			} else {
                alert("Autenticação necessária para editar cânticos.");
			}
		});
	}
}

function preencheHeader(dadosCantico, meta, tomOriginal) {
	const canticoMeta = document.getElementById("cantico-meta");
	if (!canticoMeta) return;
	const notacao     = Cancioneiro.preferencias.obter("notacao");
	const ocultar     = Cancioneiro.visibilidade.normalizar(
		Cancioneiro.preferencias.obter("ocultarCantico"), "cantico") || [];

	// Preenche o cabeçalho
	const tituloEl = document.getElementById("cantico-titulo");
	tituloEl.textContent    = dadosCantico.meta.title || meta.titulo;
	document.title = dadosCantico.meta.title || meta.titulo;

	const subtituloEl = document.getElementById("cantico-subtitulo");
	const subtitulo = dadosCantico.meta.subtitle || meta.subtitulo;
	subtituloEl.textContent = subtitulo ? `(${subtitulo})` : "";

	// Linha "autor · tom · categorias": só com o que está visível, para não sobrar nenhum " · "
	const autorEl = document.getElementById("cantico-autor");
	const tomEl = document.getElementById("cantico-tom");
	const categoriasEl = document.getElementById("cantico-categorias");
	autorEl.textContent = dadosCantico.meta.author || meta.autor || "";
	tomEl.textContent = `Tom: ${converterAcorde(tomOriginal, notacao)}`;
	categoriasEl.textContent = Array.isArray(meta.categorias) ? meta.categorias.join(" · ") : "";

	// Os três elementos ficam sempre na página (escondidos ou não); os " · " só entre os visíveis
	const nos = [];
	let visiveis = 0;
	for (const [chave, el] of [["autor", autorEl], ["tom", tomEl], ["categorias", categoriasEl]]) {
		const visivel = el.textContent !== "" && !ocultar.includes(chave);
		el.hidden = !visivel;
		if (visivel && visiveis++ > 0) nos.push(document.createTextNode(" · "));
		nos.push(el);
	}
	canticoMeta.replaceChildren(...nos);
}