// editor-folha.js — Lógica da página de edição de uma folha de cânticos

async function renderEditorFolha(folhaId) {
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
	let folhaCarregada = null;
	const estadoFolha = obterEstadoFolha();
	const sinal = window.Cancioneiro.sinalPagina();

	if (folhaId) {
		folhaCarregada = Cancioneiro.folhas.obter(folhaId);

		if (!folhaCarregada) {
			try {
				folhaCarregada = await window.Cancioneiro.dbApi.carregarFolha(folhaId);
			} catch (erro) {
				console.error("Erro ao carregar a folha:", erro);
			}
		}
	}
	if (sinal.aborted) return; // já se mudou de página

	if (!folhaCarregada) {
		document.getElementById("folha-titulo").textContent = "Folha não encontrada ou link inválido.";
		return;
	}

	if (folhaCarregada.tipo !== "privada") {
		const authResult = await window.Cancioneiro.dbApi.autenticarFolha(folhaCarregada);
		if (sinal.aborted) return;
		if (!authResult || !authResult.sucesso) {
			alert(authResult?.erro || "Não foi possível autenticar esta folha.");
			navigate("/folha", { id: folhaCarregada.id });
			return;
		}
	}

	estadoFolha.folha = folhaCarregada;
	// Os cânticos são lidos de novo ao abrir o editor (podem ter sido editados entretanto)
	estadoFolha.canticosCache = {};
	estadoFolha.indice = await carregarIndice();
	if (sinal.aborted) return;

	inicializarCabecalhoEditorFolha();
	await renderizarEditorFolha();
	if (sinal.aborted) return;

	document.addEventListener("preferencia-alterada", () => renderizarEditorFolha(), { signal: sinal });
	
	// Botão voltar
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

// -----------------------------------------------------------------------------
// SECÇÃO 3: Renderização da folha (modo edição)
// -----------------------------------------------------------------------------

let _desenhoEditorFolhaAtual = 0;

async function renderizarEditorFolha() {
	const estadoFolha = obterEstadoFolha();
	const conteudo = document.getElementById("folha-conteudo");
	if (!conteudo || !estadoFolha.folha) return; // a página já não está aberta
	const notacao = Cancioneiro.preferencias.obter("notacao");
	const mostrarAcordes = Cancioneiro.preferencias.obter("mostrarAcordes");

	// Se começar outro desenho enquanto este espera pelos cânticos, este desiste
	const desenho = ++_desenhoEditorFolhaAtual;
	const novoConteudo = document.createDocumentFragment();

	const folha = estadoFolha.folha;

	const momentosFiltrados = folha.momentos;

	// Renderiza cada momento
	for (let i = 0; i < momentosFiltrados.length; i++) {
		const momento = momentosFiltrados[i];
		const secDiv = document.createElement("div");
		secDiv.className = "folha-momento";
		secDiv.dataset.index = i;

		// --- Cabeçalho do momento com botões de edição ---
		const cabMomento = document.createElement("div");
		cabMomento.className = "folha-momento-cabecalho";

		const idxReal = folha.momentos.indexOf(momento);
		cabMomento.innerHTML = `
			<h2 class="folha-momento-titulo">${escaparHtml(momento.label)}</h2>
			<div class="btn-main btn-transparente">
				<button class="btn-renomear-momento" title="Renomear"
					data-id="${escaparHtml(momento.id)}">✎</button>
				<button class="btn-mover-momento-cima" title="Mover para cima"
					data-idx="${idxReal}" ${idxReal === 0 ? 'disabled' : ''}>↑</button>
				<button class="btn-mover-momento-baixo" title="Mover para baixo"
					data-idx="${idxReal}" ${idxReal === folha.momentos.length - 1 ? 'disabled' : ''}>↓</button>
				<button class="btn-apagar btn-apagar-momento" title="Apagar momento"
					data-id="${escaparHtml(momento.id)}">✕</button>
			</div>
		`;
		secDiv.appendChild(cabMomento);

		// --- Cânticos do momento ---
		for (const entrada of momento.canticos) {
			const canticoData = await carregarCantico(entrada.canticoId);
			if (desenho !== _desenhoEditorFolhaAtual) return;
			if (!canticoData) {
				// O cântico já não existe (foi apagado): avisa quem edita e deixa tirá-lo da folha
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
				const btn = emFalta.querySelector(".btn-remover-em-falta");
				btn.dataset.momento = momento.id;
				btn.dataset.cantico = entrada.canticoId;
				secDiv.appendChild(emFalta);
				continue;
			}

			const { meta, dados } = canticoData;
			const semitons = entrada.tom || 0;
			const tomOriginal = dados.meta.key || meta.tom;
			const tomAtual = transporAcorde(tomOriginal, semitons);

			const tomTexto = notacao === "latino"
				? Cancioneiro.parser.converterAcorde(tomOriginal, "latino")
				: tomOriginal;

			const tomApresentado = notacao === "latino"
				? Cancioneiro.parser.converterAcorde(tomAtual, "latino")
				: tomAtual;

			const letra = renderizarCantico(dados, semitons, entrada.seccoes);

			const canticoDiv = document.createElement("div");
			canticoDiv.className = "folha-cantico cantico-conteudo";
			canticoDiv.dataset.canticoId = entrada.canticoId;
			canticoDiv.dataset.momentoId = momento.id;

			canticoDiv.innerHTML = `
				<div class="folha-cantico-cabecalho">
					<div class="folha-cantico-info">
						<span class="folha-cantico-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</span>
						<span class="folha-cantico-tom">Tom: ${escaparHtml(tomTexto)}</span>
						${entrada.notas ? `<span class="folha-cantico-notas">${escaparHtml(entrada.notas)}</span>` : ""}
					</div>
					<div class="btn-main btn-normal">
						${mostrarAcordes ? `
							<transp-comp class="transp-comp"></transp-comp>
						` : ""}
						
						<button type="button" class="btn-abre-cantico" data-cantico-id="${escaparHtml(entrada.canticoId)}" title="Abrir cântico">↗</button>
						
						<button class="btn-editar-entrada" data-momento="${escaparHtml(momento.id)}"
							data-cantico="${escaparHtml(entrada.canticoId)}" title="Editar">✎</button>
						<button class="btn-apagar btn-remover-entrada" title="Remover">✕</button>
					</div>
				</div>
				<div class="cantico-letra">${letra}</div>
			`;
			secDiv.appendChild(canticoDiv);
		}

		// --- Botão adicionar cântico ---
		const btnAdicionar = document.createElement("button");
		btnAdicionar.className = "btn-adicionar-cantico";
		btnAdicionar.dataset.momento = momento.id;
		btnAdicionar.textContent = "+ Adicionar cântico";
		secDiv.appendChild(btnAdicionar);

		novoConteudo.appendChild(secDiv);
	}

	// --- Botão adicionar momento ---
	const btnAddMomento = document.createElement("button");
	btnAddMomento.id = "btn-adicionar-momento";
	btnAddMomento.textContent = "+ Adicionar momento";
	novoConteudo.appendChild(btnAddMomento);

	conteudo.replaceChildren(novoConteudo);
	// Ajusta o tamanho de TODOS os cânticos (antes só o 1.º de cada momento)
	requestAnimationFrame(ajustarTodasAsLetras);

	ligarEventosEditorFolha(momentosFiltrados);
}


// -----------------------------------------------------------------------------
// SECÇÃO 4: Eventos de edição
// -----------------------------------------------------------------------------

// function obterEntrada(momentoId, canticoId) {
// 	const estadoFolha = obterEstadoFolha();
// 	const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
// 	return momento?.canticos.find(c => c.canticoId === canticoId) || null;
// }

function ligarEventosEditorFolha(momentosFiltrados) {
	const estadoFolha = obterEstadoFolha();
	const folhaId = estadoFolha.folha.id;

	// Transposição inline
	document.querySelectorAll("#folha-conteudo .btn-transp-menos").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		btn.addEventListener("click", () => {
			const canticoId = canticoDiv.dataset.canticoId;
			const momentoId = canticoDiv.dataset.momentoId;
			const entrada = obterEntrada(momentoId, canticoId);
			if (!entrada) return;
			entrada.tom = ((entrada.tom || 0) - 1) % 12;
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	document.querySelectorAll("#folha-conteudo .spn-transp-valor").forEach(spn => {
		const canticoDiv = spn.closest(".folha-cantico");
		const canticoId = canticoDiv.dataset.canticoId;
		const momentoId = canticoDiv.dataset.momentoId;
		const entrada = obterEntrada(momentoId, canticoId);
		if (entrada) {
			const canticoData = estadoFolha.canticosCache[canticoId];
			const tomOriginal = canticoData.dados.meta.key || canticoData.meta.tom;
			const semitons = entrada.tom || 0;
			const tomAtual = transporAcorde(tomOriginal, semitons);
			const notacao = Cancioneiro.preferencias.obter("notacao");
			spn.textContent = notacao === "latino"
				? Cancioneiro.parser.converterAcorde(tomAtual, "latino")
				: tomAtual;
		}
	});

	document.querySelectorAll("#folha-conteudo .btn-transp-mais").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		btn.addEventListener("click", () => {
			const canticoId = canticoDiv.dataset.canticoId;
			const momentoId = canticoDiv.dataset.momentoId;
			const entrada = obterEntrada(momentoId, canticoId);
			if (!entrada) return;
			entrada.tom = ((entrada.tom || 0) + 1) % 12;
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	document.querySelectorAll("#folha-conteudo .btn-transp-reset").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		const canticoId = canticoDiv.dataset.canticoId;
		const momentoId = canticoDiv.dataset.momentoId;
		const entrada = obterEntrada(momentoId, canticoId);
		if (!entrada) return;
		const semitons = entrada.tom || 0;
		btn.disabled = semitons === 0;
		btn.addEventListener("click", () => {
			entrada.tom = 0;
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	// Abrir cântico em nova aba
	document.querySelectorAll(".btn-abre-cantico").forEach(btn => {
		btn.addEventListener("click", () => {
			const canticoId = btn.dataset.canticoId;
			// Abrir o cântico em uma nova aba
			window.open(`#/cantico?id=${encodeURIComponent(canticoId)}`, "_blank");
			// navigate("/cantico", { id: canticoId });
		});
	});

	// Remover cântico
	document.querySelectorAll("#folha-conteudo .btn-remover-entrada").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		btn.addEventListener("click", () => {
			const canticoId = canticoDiv.dataset.canticoId;
			const momentoId = canticoDiv.dataset.momentoId;
			if (confirm("Remover este cântico da folha?")) {
				// Altera o estado em memória (funciona para privadas e remotas) e grava
				const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
				if (!momento) return;
				momento.canticos = momento.canticos.filter(c => c.canticoId !== canticoId);
				gravarAlteracoes();
				renderizarEditorFolha();
			}
		});
	});

	// Tirar da folha um cântico que já não existe
	document.querySelectorAll(".btn-remover-em-falta").forEach(btn => {
		btn.addEventListener("click", () => {
			const momento = estadoFolha.folha.momentos.find(m => m.id === btn.dataset.momento);
			if (!momento) return;
			momento.canticos = momento.canticos.filter(c => c.canticoId !== btn.dataset.cantico);
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	// Editar entrada (secções + notas)
	document.querySelectorAll("#folha-conteudo .btn-editar-entrada").forEach(btn => {
		btn.addEventListener("click", () => {
			abrirModalEditarEntrada(btn.dataset.momento, btn.dataset.cantico);
		});
	});

	// Adicionar cântico
	document.querySelectorAll(".btn-adicionar-cantico").forEach(btn => {
		btn.addEventListener("click", () => {
			abrirOverlayAdicionar(btn.dataset.momento);
		});
	});

	// Renomear momento
	document.querySelectorAll("#folha-conteudo .btn-renomear-momento").forEach(btn => {
		btn.addEventListener("click", () => {
			const momento = estadoFolha.folha.momentos.find(m => m.id === btn.dataset.id);
			if (!momento) return;
			const novoLabel = prompt("Novo nome do momento:", momento.label);
			if (novoLabel && novoLabel.trim()) {
				momento.label = novoLabel.trim();
				gravarAlteracoes();
				renderizarEditorFolha();
			}
		});
	});

	// Mover momento para cima
	document.querySelectorAll("#folha-conteudo .btn-mover-momento-cima").forEach(btn => {
		btn.addEventListener("click", () => {
			const idx = parseInt(btn.dataset.idx);
			if (idx <= 0) return;
			const momentos = estadoFolha.folha.momentos;
			[momentos[idx - 1], momentos[idx]] = [momentos[idx], momentos[idx - 1]];
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	// Mover momento para baixo
	document.querySelectorAll("#folha-conteudo .btn-mover-momento-baixo").forEach(btn => {
		btn.addEventListener("click", () => {
			const idx = parseInt(btn.dataset.idx);
			const momentos = estadoFolha.folha.momentos;
			if (idx >= momentos.length - 1) return;
			[momentos[idx], momentos[idx + 1]] = [momentos[idx + 1], momentos[idx]];
			gravarAlteracoes();
			renderizarEditorFolha();
		});
	});

	// Apagar momento
	document.querySelectorAll("#folha-conteudo .btn-apagar-momento").forEach(btn => {
		btn.addEventListener("click", () => {
			const momento = estadoFolha.folha.momentos.find(m => m.id === btn.dataset.id);
			if (!momento) return;
			if (confirm(`Apagar o momento "${momento.label}"?`)) {
				estadoFolha.folha.momentos = estadoFolha.folha.momentos.filter(
					m => m.id !== btn.dataset.id
				);
				gravarAlteracoes();
				renderizarEditorFolha();
			}
		});
	});

	// Adicionar momento
	const btnAddMomento = document.getElementById("btn-adicionar-momento");
	if (btnAddMomento) {
		btnAddMomento.addEventListener("click", () => {
			const label = prompt("Nome do novo momento:");
			if (label && label.trim()) {
				const novoId = label.trim().toLowerCase()
					.replace(/\s+/g, "-")
					.replace(/[^a-z0-9-]/g, "");
				estadoFolha.folha.momentos.push({
					id: novoId + "-" + Date.now().toString(36),
					label: label.trim(),
					canticos: []
				});
				gravarAlteracoes();
				renderizarEditorFolha();
			}
		});
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 5: Modal de edição de entrada (tom + secções + notas)
// -----------------------------------------------------------------------------

async function abrirModalEditarEntrada(momentoId, canticoId) {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;
	const momento = folha.momentos.find(m => m.id === momentoId);
	const entrada = momento?.canticos.find(c => c.canticoId === canticoId);
	if (!entrada) return;

	const canticoData = await carregarCantico(canticoId);
	if (!canticoData) return;

	const { meta, dados } = canticoData;

	document.getElementById("modal-editar-entrada")?.remove();

	const modal = document.createElement("div");
	modal.id = "modal-editar-entrada";
	modal.innerHTML = `
		<div id="modal-interior">
			<div id="modal-cabecalho">
				<h3>${escaparHtml(dados.meta.title || meta.titulo)}</h3>
				<button id="btn-fechar-modal">✕</button>
			</div>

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

			<div class="form-acoes">
				<button id="btn-guardar-entrada">Guardar</button>
				<button id="btn-cancelar-modal">Cancelar</button>
			</div>
		</div>
	`;

	document.body.appendChild(modal);

	document.getElementById("btn-fechar-modal").addEventListener("click", () => modal.remove());
	document.getElementById("btn-cancelar-modal").addEventListener("click", () => modal.remove());

	document.getElementById("btn-guardar-entrada").addEventListener("click", () => {
		const checkboxes = modal.querySelectorAll("#modal-seccoes input[type=checkbox]");
		const todasChecked = [...checkboxes].every(cb => cb.checked);
		const selecionadas = [...checkboxes]
			.filter(cb => cb.checked)
			.map(cb => cb.value);

		entrada.seccoes = todasChecked ? null : selecionadas;
		entrada.notas = document.getElementById("modal-notas").value.trim();

		gravarAlteracoes();
		modal.remove();
		renderizarEditorFolha();
	});
}

// -----------------------------------------------------------------------------
// SECÇÃO 6: Overlay de adicionar cântico
// -----------------------------------------------------------------------------

function abrirOverlayAdicionar(momentoId) {
	const estadoFolha = obterEstadoFolha();
	document.getElementById("overlay-adicionar-cantico")?.remove();

	const overlay = document.createElement("div");
	overlay.id = "overlay-adicionar-cantico";

	overlay.innerHTML = `
		<div id="overlay-interior">
			<div id="overlay-cabecalho">
				<h3>Adicionar cântico</h3>
				<button id="btn-fechar-overlay">✕</button>
			</div>
			<div id="overlay-pesquisa-container"></div>
		</div>
	`;

	document.body.appendChild(overlay);

	const pesquisa = new Cancioneiro.Pesquisa(
		"overlay-pesquisa-container",
		estadoFolha.indice,
		(cantico) => {
			abrirOverlayPreview(cantico.id, momentoId);
		}
	);

	document.getElementById("btn-fechar-overlay").addEventListener("click", () => {
		overlay.remove();
	});

	overlay.addEventListener("click", (e) => {
		if (e.target === overlay) {
			overlay.remove();
		}
	});

	pesquisa.input.focus();
}

async function abrirOverlayPreview(canticoId, momentoId) {
	const estadoFolha = obterEstadoFolha();
	document.getElementById("overlay-preview-cantico")?.remove();

	const canticoData = await carregarCantico(canticoId);
	if (!canticoData) return;

	const { meta, dados } = canticoData;
	const notacao = Cancioneiro.preferencias.obter("notacao");
	const mostrarAcordes = Cancioneiro.preferencias.obter("mostrarAcordes");
	const tomOriginal = dados.meta.key || meta.tom;
	let semitonsPreview = 0;

	const overlay = document.createElement("div");
	overlay.id = "overlay-preview-cantico";

	function tomApresentado(semitons) {
		const tom = transporAcorde(tomOriginal, semitons);
		return notacao === "latino"
			? Cancioneiro.parser.converterAcorde(tom, "latino")
			: tom;
	}

	function construirOverlay() {
		const letra = renderizarCantico(dados, semitonsPreview);

		overlay.innerHTML = `
			<div id="overlay-preview-interior">
				<div id="overlay-preview-cabecalho">
					<button id="btn-voltar-overlay" class="btn-transparente btn-voltar">← Voltar</button>
					<div class="btn-header btn-normal">
						<button id="btn-adicionar-do-preview" class="btn-texto">Adicionar</button>
						${mostrarAcordes ? `
							<transp-comp id="preview-transp-comp"></transp-comp>
						` : ""}
					</div>
				</div>
				<div id="overlay-preview-conteudo">
					<h3 id="overlay-preview-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</h3>
					<div id="overlay-preview-meta">${escaparHtml([meta.autor, `Tom: ${converterAcorde(tomOriginal, notacao)}`].filter(Boolean).join(" · "))}</div>
					<div id="overlay-preview-letra" class="cantico-letra">${letra}</div>
				</div>
			</div>
		`;

		document.body.appendChild(overlay);

		const container = document.getElementById("overlay-preview-letra");
		requestAnimationFrame(() => ajustarTamanhoLetra(container));

		const tomPreview = document.querySelector("#preview-transp-comp .spn-transp-valor");
		if (tomPreview) { tomPreview.textContent = `${tomApresentado(semitonsPreview)}`; }

		document.querySelector("#preview-transp-comp .btn-transp-menos")?.addEventListener("click", () => {
			semitonsPreview = (semitonsPreview - 1 + 12) % 12;
			atualizarPreview();
		});

		document.querySelector("#preview-transp-comp .btn-transp-mais")?.addEventListener("click", () => {
			semitonsPreview = (semitonsPreview + 1) % 12;
			atualizarPreview();
		});

		const btnReset = document.querySelector("#preview-transp-comp .btn-transp-reset");
		btnReset?.addEventListener("click", () => {
			semitonsPreview = 0;
			atualizarPreview();
		});
		if (btnReset) btnReset.disabled = semitonsPreview === 0;

		document.getElementById("btn-voltar-overlay").addEventListener("click", () => {
			overlay.remove();
		});

		document.getElementById("btn-adicionar-do-preview").addEventListener("click", () => {
			const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
			if (momento && !momento.canticos.some(c => c.canticoId === canticoId)) {
				momento.canticos.push({
					canticoId: canticoId,
					seccoes: null,
					tom: semitonsPreview !== 0 ? semitonsPreview : null,
					notas: ""
				});
				gravarAlteracoes();
				renderizarEditorFolha();
			}

			document.getElementById("overlay-preview-cantico")?.remove();
			document.getElementById("overlay-adicionar-cantico")?.remove();
		});

		overlay.addEventListener("click", (e) => {
			if (e.target === overlay) {
				overlay.remove();
			}
		});
	}

	function atualizarPreview() {
		const letra = renderizarCantico(dados, semitonsPreview);
		const container = document.getElementById("overlay-preview-letra")
		container.innerHTML = letra;
		requestAnimationFrame(() => ajustarTamanhoLetra(container));

		const tomPreview = document.querySelector("#preview-transp-comp .spn-transp-valor");
		if (tomPreview) { tomPreview.textContent = `${tomApresentado(semitonsPreview)}`; }

		const btnReset = document.querySelector("#preview-transp-comp .btn-transp-reset");
		if (btnReset) btnReset.disabled = semitonsPreview === 0;
	}

	construirOverlay();
}

// -----------------------------------------------------------------------------
// SECÇÃO 7: Cabeçalho (edição completa)
// -----------------------------------------------------------------------------

function inicializarCabecalhoEditorFolha() {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;
	const tituloEl = document.getElementById("folha-titulo");
	const navComp = document.getElementById("nav-comp");
	const btnPartilhar = document.getElementById("btn-partilhar-folha");

	tituloEl.textContent = folha.titulo;
	document.title = folha.titulo;

	const dataFormatada = folha.data
		? new Date(folha.data + "T00:00:00").toLocaleDateString("pt-PT", {
			day: "numeric", month: "long", year: "numeric"
		})
		: "";
	document.getElementById("folha-meta").textContent =
		[dataFormatada, folha.notas].filter(Boolean).join(" · ");

	// Editar título
	document.getElementById("btn-editar-folha").addEventListener("click", async () => {
		const novoTitulo = prompt("Novo título:", folha.titulo);
		if (novoTitulo && novoTitulo.trim()) {
			estadoFolha.folha.titulo = novoTitulo.trim();
			await gravarAlteracoes();
			tituloEl.textContent = novoTitulo.trim();
			document.title = novoTitulo.trim();
		}
	});

	// Apagar folha
	document.getElementById("btn-apagar-folha").addEventListener("click", async () => {
		const remota = estadoFolha.folha.tipo !== "privada";
		const aviso = remota
			? "Tem a certeza que quer apagar esta folha? Fica guardada na reciclagem (só o administrador a pode recuperar)."
			: "Tem a certeza que quer apagar esta folha? Fica na reciclagem deste dispositivo durante 30 dias (Definições → Folhas privadas).";
		if (confirm(aviso)) {
			if (!remota) {
				if (!Cancioneiro.folhas.apagarParaReciclagem(folha.id)) return;
			} else {
				const resultado = await window.Cancioneiro.dbApi.apagarFolha(estadoFolha.folha);
				if (!resultado.sucesso) {
					alert("Não foi possível apagar a folha: " + (resultado.erro || "erro desconhecido"));
					return;
				}
			}

			navigate("/");
		}
	});

    // Visualizar folha (modo leitura)
	document.getElementById("btn-visualizar-folha").addEventListener("click", () => {
		navigate("/folha", { id: folha.id });
	});
}