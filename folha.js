// folha.js — Lógica da página de visualização de uma folha de cânticos (modo apresentação)

async function renderFolha(folhaId) {
	const app = document.getElementById("app");
	if (!app) return;
	
	app.innerHTML = `
		<header class="header-grid">
		<div class="header-info">
			<button id="btn-voltar" class="btn-transparente btn-voltar">← Voltar</button>
			<div id="folha-titulo-linha">
			<h1 id="folha-titulo"></h1>
			</div>
			<div id="folha-meta"></div>
		</div>
	
		<div class="btn-header btn-normal">
			<button id="btn-definicoes" title="Definições">⚙</button>
			<button id="btn-exportar-folha" title="Exportar folha">⤓</button>
			<button id="btn-partilhar-folha" title="Partilhar folha">➦</button>
			<button id="btn-editar-folha" title="Editar folha">✎</button>
			<nav-comp id="nav-comp" class="VerPaginas oculto"></nav-comp>
		</div>
		</header>
	
		<main id="folha-conteudo"></main>
	`;
	
	await initFolha(folhaId);
}

async function initFolha(folhaId) {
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

	estadoFolha.folha = folhaCarregada;
	estadoFolha.momentoAtivo = 0;
	// Os cânticos são lidos de novo ao abrir uma folha (podem ter sido editados entretanto)
	estadoFolha.canticosCache = {};

	if (estadoFolha.folha.tipo === "partilhada") {
		const folhasPartilhadas = JSON.parse(localStorage.getItem(Cancioneiro.folhas.KEY_PARTILHADAS) || "[]");
		if (!folhasPartilhadas.includes(folhaId)) {
			folhasPartilhadas.push(folhaId);
		}

		if (!window.Cancioneiro.dbApi.isAdminAuthenticated()) {
			localStorage.setItem(Cancioneiro.folhas.KEY_PARTILHADAS, JSON.stringify(folhasPartilhadas));
		}
	}

	// Tons definidos no editor da folha: é para eles que o "Repor" da transposição volta
	guardarTonsDaFolha(estadoFolha.folha);

	// Preferências deste dispositivo para esta folha (transposições, ver por página, o que se vê)
	const prefsLocais = carregarPrefsLocais(folhaId);
	aplicarPrefsLocais(estadoFolha.folha, prefsLocais);

	estadoFolha.indice = await carregarIndice();
	if (sinal.aborted) return;

	inicializarCabecalhoFolha();
	aplicarVisibilidadeFolha();
	await renderizarFolha();
	if (sinal.aborted) return;

	document.addEventListener("preferencia-alterada", () => renderizarFolha(), { signal: sinal });

	// Botão voltar
	document.getElementById("btn-voltar").addEventListener("click", () => {
		navigate("/");
	});

	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/folha?id=${folhaId}`,
			page_title: document.title,
			folha_id: folhaId,
			folha_titulo: estadoFolha.folha.titulo
		});
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 1: Estado da página
// -----------------------------------------------------------------------------

const PREF_STORAGE_KEY = "prefs_folha_";

function obterChavePrefs(folhaId) {
	return `${PREF_STORAGE_KEY}${folhaId}`;
}

function carregarPrefsLocais(folhaId) {
	try {
		const dados = localStorage.getItem(obterChavePrefs(folhaId));
		return dados ? JSON.parse(dados) : {};
	} catch (e) {
		console.warn("Erro ao carregar preferências locais:", e);
		return {};
	}
}

function guardarPrefsLocais(folha) {
	const folhaId = folha.id;
	const prefs = extrairPrefsAtuals(folha);

	try {
		localStorage.setItem(obterChavePrefs(folhaId), JSON.stringify(prefs));
	} catch (e) {
		console.warn("Erro ao guardar preferências locais:", e);
	}
}

// Tom definido no editor da folha (0 = tom original do cântico)
function chaveTom(momentoId, canticoId) {
	return `${momentoId}|${canticoId}`;
}

function guardarTonsDaFolha(folha) {
	const estadoFolha = obterEstadoFolha();
	estadoFolha.tonsDaFolha = {};
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(entrada => {
			estadoFolha.tonsDaFolha[chaveTom(momento.id, entrada.canticoId)] = entrada.tom || 0;
		});
	});
}

function tomDaFolha(momentoId, canticoId) {
	return obterEstadoFolha().tonsDaFolha?.[chaveTom(momentoId, canticoId)] || 0;
}

function extrairPrefsAtuals(folha) {
	const estadoFolha = obterEstadoFolha();
	const prefs = {
		verPaginas: folha.verPaginas || false,
		transposicoes: {}
	};

	// Só se guarda o tom quando é diferente do que o editor da folha definiu
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(cantico => {
			if ((cantico.tom || 0) !== tomDaFolha(momento.id, cantico.canticoId)) {
				prefs.transposicoes[cantico.canticoId] = cantico.tom || 0;
			}
		});
	});

	// O que este dispositivo escolheu ver nesta folha (sem escolha: usa a predefinição da folha)
	if (Array.isArray(estadoFolha.ocultarLocal)) {
		prefs.ocultar = estadoFolha.ocultarLocal;
	}

	return prefs;
}

function aplicarPrefsLocais(folha, prefs) {
	const estadoFolha = obterEstadoFolha();
	if (prefs.verPaginas !== undefined) {
		folha.verPaginas = prefs.verPaginas;
	}
	estadoFolha.ocultarLocal = Cancioneiro.visibilidade.normalizar(prefs.ocultar, "folha");

	if (prefs.transposicoes) {
		folha.momentos.forEach(momento => {
			momento.canticos.forEach(cantico => {
				if (prefs.transposicoes[cantico.canticoId] !== undefined) {
					cantico.tom = prefs.transposicoes[cantico.canticoId];
				}
			});
		});
	}
}

// --- Menu "Mostrar" na folha ---

// O que a folha esconde por omissão (definido no editor da folha, igual para todos)
function predefinicaoOcultarFolha(folha) {
	return Cancioneiro.visibilidade.normalizar(folha?.ocultar, "folha")
		?? [...Cancioneiro.visibilidade.OCULTAS_FOLHA_POR_OMISSAO];
}

// O que está escondido agora neste dispositivo
function ocultarAtualFolha() {
	const estadoFolha = obterEstadoFolha();
	return estadoFolha.ocultarLocal ?? predefinicaoOcultarFolha(estadoFolha.folha);
}

// lista = escolha deste dispositivo; null = voltar à predefinição da folha ("Repor")
function definirOcultarFolha(lista) {
	const estadoFolha = obterEstadoFolha();
	estadoFolha.ocultarLocal = lista === null ? null : Cancioneiro.visibilidade.normalizar(lista, "folha");
	guardarPrefsLocais(estadoFolha.folha);
	aplicarVisibilidadeFolha();
}

function aplicarVisibilidadeFolha() {
	Cancioneiro.visibilidade.aplicar(ocultarAtualFolha());
}

// -----------------------------------------------------------------------------
// SECÇÃO 2: Carregamento de dados
// -----------------------------------------------------------------------------


// -----------------------------------------------------------------------------
// SECÇÃO 3: Renderização da folha (modo apresentação)
// -----------------------------------------------------------------------------

let _desenhoFolhaAtual = 0;

async function renderizarFolha() {
	const estadoFolha = obterEstadoFolha();
	const conteudo = document.getElementById("folha-conteudo");
	if (!conteudo || !estadoFolha.folha) return; // a página já não está aberta
	const notacao = Cancioneiro.preferencias.obter("notacao");
	const mostrarAcordes = Cancioneiro.preferencias.obter("mostrarAcordes");

	// Se começar outro desenho enquanto este espera pelos cânticos, este desiste
	const desenho = ++_desenhoFolhaAtual;
	const novoConteudo = document.createDocumentFragment();

	const folha = estadoFolha.folha;
	const verPaginas = folha.verPaginas === true;

	const navComp = document.getElementById("nav-comp");
	if (navComp) {
		if (verPaginas) {
			navComp.classList.remove("oculto");
		}
		else {
			navComp.classList.add("oculto");
		}
	}

	const momentosFiltrados = folha.momentos.filter(
		m => m.canticos.length > 0
	);

	// Renderiza cada momento
	for (let i = 0; i < momentosFiltrados.length; i++) {
		const momento = momentosFiltrados[i];
		const oculto = verPaginas === true && i !== estadoFolha.momentoAtivo ? "oculto" : "";
		const secDiv = document.createElement("div");
		secDiv.className = `folha-momento ${oculto}`;
		secDiv.dataset.index = i;

		// --- Cabeçalho do momento (sem botões de edição) ---
		const cabMomento = document.createElement("div");
		cabMomento.className = "folha-momento-cabecalho";
		cabMomento.innerHTML = `<h2 class="folha-momento-titulo">${escaparHtml(momento.label)}</h2>`;
		secDiv.appendChild(cabMomento);

		// --- Cânticos do momento ---
		for (const entrada of momento.canticos) {
			const canticoData = await carregarCantico(entrada.canticoId);
			if (desenho !== _desenhoFolhaAtual) return;
			if (!canticoData) continue;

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

			const autor = dados.meta.author || meta.autor;
			const categorias = Array.isArray(meta.categorias) ? meta.categorias : [];

			canticoDiv.innerHTML = `
				<div class="folha-cantico-cabecalho">
					<div class="folha-cantico-info">
						<span class="folha-cantico-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</span>
						${autor ? `<span class="folha-cantico-autor">${escaparHtml(autor)}</span>` : ""}
						<span class="folha-cantico-tom">Tom: ${escaparHtml(tomTexto)}</span>
						${categorias.length ? `<span class="folha-cantico-categorias">${escaparHtml(categorias.join(" · "))}</span>` : ""}
						${entrada.notas ? `<span class="folha-cantico-notas">${escaparHtml(entrada.notas)}</span>` : ""}
					</div>
					<div class="btn-main btn-normal">
						${mostrarAcordes ? `
							<transp-comp class="transp-comp"></transp-comp>
						` : ""}

						<button type="button" class="btn-abre-cantico" data-cantico-id="${escaparHtml(entrada.canticoId)}" title="Abrir cântico">↗</button>
					</div>
				</div>
				<div class="cantico-letra">${letra}</div>
			`;
			secDiv.appendChild(canticoDiv);
		}

		novoConteudo.appendChild(secDiv);
	}

	conteudo.replaceChildren(novoConteudo);
	// Ajusta o tamanho de TODOS os cânticos (antes só o 1.º de cada momento)
	requestAnimationFrame(ajustarTodasAsLetras);

	ligarEventos(momentosFiltrados);

	// Renderiza navegação entre momentos se estiver em modo apresentar individual
	atualizarNavegacao(momentosFiltrados);
}


// -----------------------------------------------------------------------------
// SECÇÃO 4: Eventos (transposição e navegação)
// -----------------------------------------------------------------------------

function obterEntrada(momentoId, canticoId) {
	const estadoFolha = obterEstadoFolha();
	const momento = estadoFolha.folha.momentos.find(m => m.id === momentoId);
	return momento?.canticos.find(c => c.canticoId === canticoId) || null;
}

function ligarEventos(momentosFiltrados) {
	const nav = document.getElementById("nav-comp");
	if (!nav) return;

	const estadoFolha = obterEstadoFolha();
	// Transposição inline
	document.querySelectorAll("#folha-conteudo .btn-transp-menos").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		btn.addEventListener("click", () => {
			const canticoId = canticoDiv.dataset.canticoId;
			const momentoId = canticoDiv.dataset.momentoId;
			const entrada = obterEntrada(momentoId, canticoId);
			if (!entrada) return;
			entrada.tom = ((entrada.tom || 0) - 1) % 12;
			guardarPrefsLocais(estadoFolha.folha);
			renderizarFolha();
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
			guardarPrefsLocais(estadoFolha.folha);
			renderizarFolha();
		});
	});

	// "Repor" volta ao tom definido no editor da folha (não ao tom original do cântico)
	document.querySelectorAll("#folha-conteudo .btn-transp-reset").forEach(btn => {
		const canticoDiv = btn.closest(".folha-cantico");
		const canticoId = canticoDiv.dataset.canticoId;
		const momentoId = canticoDiv.dataset.momentoId;
		const entrada = obterEntrada(momentoId, canticoId);
		if (!entrada) return;
		btn.disabled = (entrada.tom || 0) === tomDaFolha(momentoId, canticoId);
		btn.addEventListener("click", () => {
			const entrada = obterEntrada(momentoId, canticoId);
			if (!entrada) return;
			entrada.tom = tomDaFolha(momentoId, canticoId);
			guardarPrefsLocais(estadoFolha.folha);
			renderizarFolha();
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


	// Navegação entre momentos (modo apresentar individual)
	const btnAnterior = nav?.querySelector("button#btn-anterior");
	const btnSeguinte = nav?.querySelector("button#btn-seguinte");

	if (btnAnterior) {
		btnAnterior.disabled = estadoFolha.momentoAtivo <= 0;
		btnAnterior.onclick = () => {
			if (estadoFolha.momentoAtivo > 0) {
				estadoFolha.momentoAtivo--;
				renderizarFolha();
			}
		};
	}
	if (btnSeguinte) {
		btnSeguinte.disabled = estadoFolha.momentoAtivo >= momentosFiltrados.length - 1;
		btnSeguinte.onclick = () => {
			if (estadoFolha.momentoAtivo < momentosFiltrados.length - 1) {
				estadoFolha.momentoAtivo++;
				renderizarFolha();
			}
		};
	}
}

function atualizarNavegacao(momentosFiltrados) {
	const estadoFolha = obterEstadoFolha();
	const navComp = document.getElementById("nav-comp");
	const btnIndice = document.getElementById("btn-indice");

	if (!navComp || !btnIndice) return;

	const folha = estadoFolha.folha;
	const verPaginas = folha.verPaginas === true && momentosFiltrados.length > 1;

	if (verPaginas) {
		navComp.classList.remove("oculto");

		let navDropdown = document.getElementById("folha-nav-dropdown");
		if (!navDropdown) {
			navDropdown = document.createElement("ul");
			navDropdown.id = "folha-nav-dropdown";
			navDropdown.className = "dropdown oculto";
			navComp.appendChild(navDropdown);

			btnIndice.addEventListener("click", (e) => {
				navDropdown.classList.toggle("oculto");
			});

			document.addEventListener("click", (e) => {
				if (!navDropdown.contains(e.target) && e.target !== btnIndice) {
					navDropdown.classList.add("oculto");
				}
			}, { signal: window.Cancioneiro.sinalPagina() });
		}

		navDropdown.innerHTML = "";
		momentosFiltrados.forEach((m, i) => {
			const li = document.createElement("li");
			li.textContent = m.label;
			if (i === estadoFolha.momentoAtivo) {
				li.classList.add("ativo");
			}

			li.addEventListener("click", () => {
				estadoFolha.momentoAtivo = i;
				navDropdown.classList.add("oculto");
				renderizarFolha();
			});

			navDropdown.appendChild(li);
		});
	} else {
		navComp.classList.add("oculto");
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 5A: Autenticação e edição
// -----------------------------------------------------------------------------

async function abrirEditor() {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;

	// Se for folha privada, vai direto para o editor
	if (folha.tipo === "privada") {
		navigate("/editor-folha", { id: folha.id });
		return;
	}

	// Se for partilhada ou pública, pede autenticação
	const resultado = await window.Cancioneiro.dbApi.autenticarFolha(folha);

	if (resultado.sucesso) {
		navigate("/editor-folha", { id: folha.id });
	} else {
		alert(resultado.erro || "Não foi possível autenticar.");
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 5B: Partilha de folhas
// -----------------------------------------------------------------------------
async function abrirOverlayPartilha() {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;

	// Cria/obtém o overlay
	let overlay = document.getElementById("overlay-partilha");
	if (!overlay) {
		overlay = document.createElement("div");
		overlay.id = "overlay-partilha";
		overlay.className = "overlay overlay-visivel";
		document.body.appendChild(overlay);

		overlay.addEventListener("click", (e) => {
			if (e.target === overlay) fecharOverlayPartilha();
		});
	} else {
		overlay.classList.add("overlay-visivel");
	}

	// Cria/obtém o painel
	let painel = document.getElementById("painel-partilha");
	if (!painel) {
		painel = document.createElement("div");
		painel.id = "painel-partilha";
		painel.className = "painel painel-aberto";
		document.body.appendChild(painel);
	} else {
		painel.classList.add("painel-aberto");
		painel.classList.remove("painel-fechado");
	}

	// Código guardado neste dispositivo (localStorage)
	const codigoGuardado = folha.tipo !== "privada" ? window.Cancioneiro.dbApi.obterCodigoGuardado(folha.id) : null;
	const _authFolha = { sucesso: Boolean(codigoGuardado), codigo: codigoGuardado };
	const _authAdmin = window.Cancioneiro.dbApi.isAdminAuthenticated();


	// Renderiza conteúdo
	painel.innerHTML = `
		<div class="painel-conteudo">
			<div class="painel-cabecalho">
				<h2>Partilhar Folha</h2>
				<button id="btn-fechar-partilha" class="btn-fechar">✕</button>
			</div>

			<div class="painel-corpo">
				<!-- Opções de tipo -->
				${folha.tipo === "privada" || _authFolha.sucesso || _authAdmin ? `
					<div class="opcao-partilha ${folha.tipo === "privada" ? "opcao-selecionada" : ""}">
						<div class="opcao-info">
							<h3>Privada</h3>
							<p>Apenas você pode aceder</p>
						</div>
						<button class="btn-opcao-partilha" data-tipo="privada" 
								${folha.tipo === "privada" ? "disabled" : ""}>
							${folha.tipo === "privada" ? "Tipo atual" : "Tornar privada"}
						</button>
					</div>

					<div class="opcao-partilha ${folha.tipo === "partilhada" ? "opcao-selecionada" : ""}">
						<div class="opcao-info">
							<h3>Partilhada</h3>
							<p>Qualquer pessoa com link pode aceder e editar</p>
						</div>
						<button class="btn-opcao-partilha" data-tipo="partilhada" 
								${folha.tipo === "partilhada" ? "disabled" : ""}>
							${folha.tipo === "partilhada" ? "Tipo atual" : "Tornar partilhada"}
						</button>
					</div>

					<div class="opcao-partilha ${folha.tipo === "publica" ? "opcao-selecionada" : ""}">
						<div class="opcao-info">
							<h3>Pública</h3>
							<p>Qualquer pessoa pode ver (leitura apenas)</p>
						</div>
						<button class="btn-opcao-partilha" data-tipo="publica" 
								${folha.tipo === "publica" ? "disabled" : ""}>
							${folha.tipo === "publica" ? "Tipo atual" : "Tornar pública"}
						</button>
					</div>
				` : ""}

				<!-- Seção compartilhamento -->
				${folha.tipo !== "privada" ? `
					<div class="secao-compartilhamento">
						<h3>Partilhar esta folha</h3>
						
						<div class="grupo-link">
							<label>Link:</label>
							<div class="link-container">
								<input type="text" id="inp-link-partilha" readonly 
									value="${escaparHtml(gerarLinkPartilha(folha.id))}">
								<button id="btn-copiar-link" class="btn-secundario">Copiar</button>
							</div>
						</div>

						<div class="grupo-qrcode">
							<label>QR Code:</label>
							<div id="container-qrcode"></div>
						</div>
					</div>

					${_authFolha.sucesso || _authAdmin ? `
						<div class="secao-codigo">
							<h3>Código de edição</h3>

							${_authFolha.sucesso? `
								<div class="grupo-codigo-edicao">
									<div class="codigo-container">
										<input type="text" id="inp-codigo-edicao" readonly 
											value="${escaparHtml(_authFolha.codigo)}">
										<button id="btn-copiar-codigo" class="btn-secundario">Copiar</button>
									</div>
									<button id="btn-esquecer-codigo" class="btn-secundario">Esquecer código neste dispositivo</button>
								</div>
							` : ""}

							<div class="editar-codigo">
								<p>Se quiser alterar o código de edição, clique no botão abaixo. 
								Isto invalidará o código antigo.</p>
								<button id="btn-alterar-codigo" class="btn-primario">Alterar código${!_authFolha.sucesso && _authAdmin ? ` (Admin)` : ``}</button>
							</div>
						</div>
					` : ""}
				` : ""}

				<!-- Guardar cópia -->
				${folha.tipo !== "privada" ? `
					<div class="secao-copiar">
						<h3>Guardar nesta App</h3>
						<p>Cria uma cópia privada desta folha no seu dispositivo</p>
						<button id="btn-copiar-folha-privada" class="btn-primario">⬇ Guardar cópia</button>
					</div>
				` : ""}
			</div>
		</div>
	`;

	// Eventos dos botões
	await ligarEventosPartilha();
}

async function ligarEventosPartilha() {
	const estadoFolha = obterEstadoFolha();
	// Fechar
	document.getElementById("btn-fechar-partilha")?.addEventListener("click", fecharOverlayPartilha);

	// Mudar tipo
	document.querySelectorAll(".btn-opcao-partilha:not([disabled])").forEach(btn => {
		btn.addEventListener("click", async () => {
			await alterarTipoFolha(btn.dataset.tipo);
			abrirOverlayPartilha();
		});
	});

	const folha = estadoFolha.folha;
	if (folha.tipo !== "privada") {
		// Copiar link
		document.getElementById("btn-copiar-link")?.addEventListener("click", () => {
			const input = document.getElementById("inp-link-partilha");
			input.select();
			document.execCommand("copy");
			alert("Link copiado!");
		});

		// QR Code
		gerarQRCode(gerarLinkPartilha(folha.id));

		// Secção de código de edição (se o código está guardado neste dispositivo)
		const dbApi = window.Cancioneiro.dbApi;
		const temCodigo = Boolean(dbApi.obterCodigoGuardado(folha.id));
		const _authAdmin = dbApi.isAdminAuthenticated();

		// Copiar código
		if (temCodigo) {
			document.getElementById("btn-copiar-codigo")?.addEventListener("click", () => {
				const input = document.getElementById("inp-codigo-edicao");
				input.select();
				document.execCommand("copy");
				alert("Código copiado!");
			});

			document.getElementById("btn-esquecer-codigo")?.addEventListener("click", () => {
				if (!confirm("Esquecer o código desta folha neste dispositivo? Vai ter de o introduzir de novo para editar.")) return;
				dbApi.esquecerCodigo(folha.id);
				abrirOverlayPartilha();
			});
		}
		// Alterar código
		if (temCodigo || _authAdmin) {
			document.getElementById("btn-alterar-codigo")?.addEventListener("click", async () => {
				const novoCodigo = dbApi.pedirNovoCodigo("Novo código de edição");
				if (novoCodigo === null) return;
				const resultado = await dbApi.alterarCodigo(folha, novoCodigo);
				if (resultado.sucesso) {
					folha.codigoSalt = resultado.novoSalt;
					alert(`Código alterado.\nNovo código: ${resultado.codigo}`);
					abrirOverlayPartilha();
				} else {
					alert("Não foi possível alterar o código: " + (resultado.erro || "erro desconhecido"));
				}
			});
		}

		// Guardar cópia
		document.getElementById("btn-copiar-folha-privada")?.addEventListener("click", guardarCopiaPrivada);
	}
}

function fecharOverlayPartilha() {
	const overlay = document.getElementById("overlay-partilha");
	const painel = document.getElementById("painel-partilha");

	overlay?.classList.remove("overlay-visivel");
	painel?.classList.remove("painel-aberto");
	painel?.classList.add("painel-fechado");
}

function gerarLinkPartilha(folhaId) {
    const base = new URL(window.location.href);
    const basePath = `${base.origin}${base.pathname}`.replace(/\/$/, "");
    const hashRoute = `/#/folha?id=${encodeURIComponent(String(folhaId))}`;
    return `${basePath}${hashRoute}`;
}

function gerarQRCode(url) {
	const container = document.getElementById("container-qrcode");
	if (!container) return;

	const qrcodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`;
	const img = document.createElement("img");
	img.src = qrcodeUrl;
	img.alt = "QR Code";
	img.className = "qrcode-imagem";

	container.innerHTML = "";
	container.appendChild(img);
}

async function alterarTipoFolha(novoTipo) {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;

	if (folha.tipo === novoTipo) return;

	try {
		const resultado = await window.Cancioneiro.dbApi.moverFolha(folha, novoTipo);

		if (!resultado.sucesso) {
			alert("Erro ao alterar tipo: " + (resultado.erro || "Desconhecido"));
			return;
		}

		// Mantém as preferências locais (verPaginas, transposições) na folha no novo tipo
		const novaFolha = resultado.folha || { ...folha, tipo: novoTipo };
		aplicarPrefsLocais(novaFolha, carregarPrefsLocais(novaFolha.id));
		estadoFolha.folha = novaFolha;

		// Partilhadas abertas neste dispositivo ficam na lista da página inicial
		if (novoTipo === "partilhada") {
			const lista = JSON.parse(localStorage.getItem(Cancioneiro.folhas.KEY_PARTILHADAS) || "[]");
			if (!lista.includes(novaFolha.id)) {
				lista.push(novaFolha.id);
				localStorage.setItem(Cancioneiro.folhas.KEY_PARTILHADAS, JSON.stringify(lista));
			}
		}

		// Se foi gerado um novo código, atualiza o estado
		//if (resultado.codigo) {
		//	estadoFolha.folha.codigoEdicao = resultado.codigo;
		//}

		alert("Tipo de folha alterado com sucesso!");
	} catch (error) {
		console.error("Erro ao alterar tipo:", error);
		alert("Erro: " + error.message);
	}
}

function guardarCopiaPrivada() {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;
	const folhaClone = JSON.parse(JSON.stringify(folha));

	// Remove campos de Firebase
	delete folhaClone.id;
	delete folhaClone.codigoHash;
	delete folhaClone.codigoSalt;
	delete folhaClone.verPaginas;
	delete folhaClone.ocultarMeta; // campo antigo, já não usado
	delete folhaClone.codigoEdicao;
	delete folhaClone.dataCriacao;
	delete folhaClone.dataModificacao;
	folhaClone.tipo = "privada";

	// Cria e guarda localmente
	const resultado = window.Cancioneiro.folhas.criar(folhaClone.titulo, folhaClone.data, folhaClone.notas);
	if (!resultado) return; // sem espaço: o aviso já foi mostrado
	resultado.momentos = folhaClone.momentos;
	// A cópia fica com a mesma predefinição do que se vê
	if (Array.isArray(folhaClone.ocultar)) resultado.ocultar = folhaClone.ocultar;
	if (!window.Cancioneiro.folhas.guardar(resultado)) return;

	alert("Cópia guardada com sucesso!");
	navigate("/editor-folha", { id: resultado.id });
}

// -----------------------------------------------------------------------------
// SECÇÃO 6: Cabeçalho (visualização apenas)
// -----------------------------------------------------------------------------

function inicializarCabecalhoFolha() {
	const estadoFolha = obterEstadoFolha();
	const folha = estadoFolha.folha;
	const tituloEl = document.getElementById("folha-titulo");

	tituloEl.textContent = folha.titulo;
	document.title = folha.titulo;

	const dataFormatada = folha.data
		? new Date(folha.data + "T00:00:00").toLocaleDateString("pt-PT", {
			day: "numeric", month: "long", year: "numeric" })
		: "";

	document.getElementById("folha-meta").textContent =
		[dataFormatada, folha.notas].filter(Boolean).join(" · ");

	// Botão de editar
	const btnEditar = document.getElementById("btn-editar-folha");
	if (btnEditar) {
		btnEditar.addEventListener("click", abrirEditor);
	}

	// Botão de partilhar
	const btnPartilhar = document.getElementById("btn-partilhar-folha");
	if (btnPartilhar) {
		btnPartilhar.addEventListener("click", () => {
			abrirOverlayPartilha();
		});
	}
	// Abre overlay com as três opções: Privada, Partilhada, Pública
	// tipo atual está bloqueado
	// Botão para criar cópia da folha na app (privada)
	// ao primir partilhada ou pública, tenta autenticar
		// com a autenticação sucedida, move folha para o tipo correspondente
	// Caso seja partilhada ou pública:
		// mostra link com opção para copiar e QR code
		// Caso admin esteja autenticado, mostra código de edição
		
	// Botão de exportar
	const btnExportar = document.getElementById("btn-exportar-folha");
	if (btnExportar) {
		btnExportar.addEventListener("click", abrirOverlayExportacao);
	}
}