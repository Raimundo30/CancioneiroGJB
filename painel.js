// painel.js — Carrega e injeta o painel partilhado em qualquer página

window.Cancioneiro = window.Cancioneiro || {};
window.Cancioneiro.painelPronto = false;

(async function () {
	try {
		// O painel usa funções de outros ficheiros (folhas.js, folha.js…): só se configura
		// depois de todos os scripts terem corrido (DOMContentLoaded), mesmo que o painel.html
		// chegue antes.
		const domPronto = document.readyState === "loading"
			? new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }))
			: Promise.resolve();
		const [html] = await Promise.all([fetch("painel.html").then(r => r.text()), domPronto]);

		const container = document.createElement("div");
		container.innerHTML = html;
		document.body.appendChild(container);

		window.Cancioneiro.painelPronto = true;
		document.dispatchEvent(new CustomEvent("painel-pronto"));
	} catch (e) {
		console.error("Erro ao carregar o painel:", e);
	}
})();

function configurarPainelDefinicoes() {
	const painel = document.getElementById("painel-definicoes");
	const overlay = document.getElementById("overlay-definicoes");
	if (!painel || !overlay) return;

	function abrirPainel() {
		const painel = document.getElementById("painel-definicoes");
		const overlay = document.getElementById("overlay-definicoes");
		if (!painel || !overlay) return;

		atualizarBotoes();

		painel.classList.remove("painel-fechado");
		painel.classList.add("painel-aberto");
		overlay.classList.add("overlay-visivel");
	}

	function fecharPainel() {
		const painel = document.getElementById("painel-definicoes");
		const overlay = document.getElementById("overlay-definicoes");
		if (!painel || !overlay) return;

		painel.classList.remove("painel-aberto");
		painel.classList.add("painel-fechado");
		overlay.classList.remove("overlay-visivel");
	}

	function atualizarBotoes() {
		// Obtém a rota apenas uma vez fora do loop
		const route = typeof getRoute === "function" ? getRoute() : { path: "/" };
		const ehFolha = route.path === "/folha";
		const ehCantico = route.path === "/cantico";
		const ehEditorFolha = route.path === "/editor-folha";

		document.querySelectorAll(".opcao-toggle[data-pref][data-valor]").forEach((btn) => {
			const chave = btn.dataset.pref;
			const valor = btn.dataset.valor;
			const atual = Cancioneiro.preferencias.obter(chave);
			btn.classList.toggle("ativo", String(atual) === String(valor));
		});

		// Atualiza o estado do toggle de admin e visibilidade dos elementos admin
		const toggleAdmin = document.getElementById("toggle-admin");
		const adminAutenticado = window.Cancioneiro.dbApi.isAdminAuthenticated();

		if (toggleAdmin) {
			toggleAdmin.checked = adminAutenticado;
		}

		if (adminAutenticado) {
			document.querySelectorAll(".admin").forEach((elemento) => {
				elemento.classList.remove("oculto");
			});
		} else {
			document.querySelectorAll(".admin").forEach((elemento) => {
				elemento.classList.add("oculto");
			});
		}

		// Atualiza o estado do toggle de fullscreen
		const toggleFullscreen = document.getElementById("toggle-fullscreen");
		if (toggleFullscreen) {
			toggleFullscreen.checked = Boolean(document.fullscreenElement);
		}

		// Mostra só os elementos do painel que fazem sentido na página atual
		// (só dentro do painel: as páginas também podem usar estas classes)
		painel.querySelectorAll(".folha, .cantico, .editor-folha").forEach((elemento) => {
			const visivel = (ehFolha && elemento.classList.contains("folha")) ||
				(ehCantico && elemento.classList.contains("cantico")) ||
				(ehEditorFolha && elemento.classList.contains("editor-folha"));
			elemento.classList.toggle("oculto", !visivel);
		});

		// Atualiza o toggle de ver páginas com base no estado da folha
		const estadoFolha = typeof obterEstadoFolha === "function" ? obterEstadoFolha() : null;
		const toggleVerPaginas = document.getElementById("toggle-verPaginas");
		if (toggleVerPaginas) {
			toggleVerPaginas.checked = Boolean(estadoFolha?.folha && estadoFolha.folha.verPaginas);
		}

		renderizarMostrar();
	}

	// Evita múltiplos binds
	if (!painel.dataset.bindado) {
		painel.dataset.bindado = "true";

		document.addEventListener("click", (e) => {
			const abrir = e.target.closest("#btn-definicoes");
			if (abrir) {
				abrirPainel();
				return;
			}

			const fechar = e.target.closest("#btn-fechar-painel");
			if (fechar) {
				fecharPainel();
				return;
			}

			if (e.target === overlay) {
				fecharPainel();
			}
		});
	}

	atualizarBotoes();

	// Eventos dos toggles (só uma vez)
	document.querySelectorAll(".opcao-toggle[data-pref][data-valor]").forEach((btn) => {
		btn.onclick = () => {
			const chave = btn.dataset.pref;
			const valor = btn.dataset.valor;
			Cancioneiro.preferencias.definir(chave, valor);
			atualizarBotoes();
		};
	});

	const toggleAdmin = document.getElementById("toggle-admin");
	if (toggleAdmin && !toggleAdmin.dataset.bindado) {
		toggleAdmin.dataset.bindado = "true";
		toggleAdmin.addEventListener("click", async () => {
			if (toggleAdmin.checked) {
				const resultado = await window.Cancioneiro.dbApi.authAdmin();
				if (!resultado.sucesso) {
					toggleAdmin.checked = false;
				}
			} else {
				await window.Cancioneiro.dbApi.logoutAdmin();
			}
			atualizarBotoes();

			document.dispatchEvent(new CustomEvent("admin-alterado", {
				detail: {
					autenticado: toggleAdmin.checked
				}
			}));
		});
	}

	const toggleFullscreen = document.getElementById("toggle-fullscreen");
	if (toggleFullscreen && !toggleFullscreen.dataset.bindado) {
		toggleFullscreen.dataset.bindado = "true";
		toggleFullscreen.addEventListener("change", async () => {
			try {
				if (toggleFullscreen.checked) {
					await document.documentElement.requestFullscreen();
				} else if (document.fullscreenElement) {
					await document.exitFullscreen();
				}
			} catch (erro) {
				console.error("Erro ao alternar fullscreen:", erro);
				toggleFullscreen.checked = Boolean(document.fullscreenElement);
			}
			atualizarBotoes();
		});
	}

	const toggleVerPaginas = document.getElementById("toggle-verPaginas");
	if (toggleVerPaginas && !toggleVerPaginas.dataset.bindado) {
		toggleVerPaginas.dataset.bindado = "true";
		toggleVerPaginas.addEventListener("change", () => {
			const valor = Boolean(toggleVerPaginas.checked);
			const estadoFolha = obterEstadoFolha();
	
			if (estadoFolha && estadoFolha.folha) {
				estadoFolha.folha.verPaginas = valor;
			}
			if (estadoFolha) {
				estadoFolha.verPaginas = valor;
			}
	
			if (estadoFolha && estadoFolha.folha) {
				guardarPrefsLocais(estadoFolha.folha);
			}
	
			document.dispatchEvent(new CustomEvent("preferencia-alterada", {
				detail: {
					chave: "verPaginas",
					valor: valor
				}
			}));
		});
	}

	configurarMostrar();
	configurarFolhasPrivadas();

	const btnNovoCantico = document.getElementById("btn-novo-cantico");
	if (btnNovoCantico && !btnNovoCantico.dataset.bindado) {
		btnNovoCantico.dataset.bindado = "true";
		btnNovoCantico.addEventListener("click", () => {
			if (window.Cancioneiro.dbApi.isAdminAuthenticated()) {
				navigate("/editor-cantico");
				fecharPainel();
			} else {
				alert("Apenas administradores podem criar novos cânticos");
			}
		});
	}

	const btnApagarCantico = document.getElementById("btn-apagar-cantico");
	if (btnApagarCantico && !btnApagarCantico.dataset.bindado) {
		btnApagarCantico.dataset.bindado = "true";
		btnApagarCantico.addEventListener("click", async () => {
			if (window.Cancioneiro.dbApi.isAdminAuthenticated()) {
				const { params } = getRoute();
				const canticoId = params.get("id");
				if (confirm("Tem a certeza que deseja apagar este cântico com ID " + canticoId + "? Esta ação não pode ser desfeita. Prima OK para confirmar.")) {
					const result = await window.Cancioneiro.dbApi.apagarCantico(canticoId);
					if (result.sucesso) {
						alert("Cântico apagado com sucesso.");
						navigate("/");
						fecharPainel();
					} else {
						alert("Erro ao apagar o cântico: " + result.mensagem);
					}
				}
			}
			else {
				alert("Apenas administradores podem apagar cânticos");
			}
		});
	}

	const btnReconstruirPacote = document.getElementById("btn-reconstruir-pacote");
	if (btnReconstruirPacote && !btnReconstruirPacote.dataset.bindado) {
		btnReconstruirPacote.dataset.bindado = "true";
		btnReconstruirPacote.addEventListener("click", async () => {
			if (!window.Cancioneiro.dbApi.isAdminAuthenticated()) {
				alert("Apenas administradores podem reconstruir o pacote de cânticos");
				return;
			}
			const textoOriginal = btnReconstruirPacote.textContent;
			btnReconstruirPacote.disabled = true;
			btnReconstruirPacote.textContent = "A reconstruir…";
			const resultado = await window.Cancioneiro.dbApi.verificarPacote(true);
			btnReconstruirPacote.disabled = false;
			btnReconstruirPacote.textContent = textoOriginal;
			if (resultado.sucesso) {
				alert(`Pacote reconstruído com ${resultado.total} cânticos.`);
			} else {
				alert("Erro ao reconstruir o pacote: " + resultado.erro);
			}
		});
	}
}

// -----------------------------------------------------------------------------
// Menu "Mostrar": o que se vê além da letra e dos acordes
//   Cântico: uma escolha para todos os cânticos, neste dispositivo.
//   Folha: a escolha deste dispositivo para esta folha; "Repor" volta à predefinição da folha.
//   Editor da folha: a predefinição da folha (o que todos veem ao abrir).
// -----------------------------------------------------------------------------

function contextoMostrar() {
	const route = typeof getRoute === "function" ? getRoute() : { path: "/" };
	const vis = window.Cancioneiro.visibilidade;
	const estadoFolha = typeof obterEstadoFolha === "function" ? obterEstadoFolha() : null;

	if (route.path === "/cantico") {
		return {
			tipo: "cantico",
			nota: "Vale para todos os cânticos, neste dispositivo.",
			obter: () => vis.normalizar(window.Cancioneiro.preferencias.obter("ocultarCantico"), "cantico") || [],
			definir: (lista) => window.Cancioneiro.preferencias.definir("ocultarCantico", lista),
			repor: () => window.Cancioneiro.preferencias.definir("ocultarCantico", [])
		};
	}
	if (route.path === "/folha" && estadoFolha?.folha && typeof ocultarAtualFolha === "function") {
		return {
			tipo: "folha",
			nota: "Só neste dispositivo. “Repor” volta ao que está definido na folha.",
			obter: ocultarAtualFolha,
			definir: definirOcultarFolha,
			repor: () => definirOcultarFolha(null)
		};
	}
	if (route.path === "/editor-folha" && estadoFolha?.folha && typeof predefinicaoOcultarFolha === "function") {
		const gravar = (lista) => {
			estadoFolha.folha.ocultar = vis.normalizar(lista, "folha");
			gravarAlteracoes();
		};
		return {
			tipo: "folha",
			nota: "O que todos veem ao abrir esta folha. Cada pessoa pode mudar no seu dispositivo.",
			obter: () => predefinicaoOcultarFolha(estadoFolha.folha),
			definir: gravar,
			repor: () => gravar([...vis.OCULTAS_FOLHA_POR_OMISSAO])
		};
	}
	return null;
}

function renderizarMostrar() {
	const lista = document.getElementById("lista-mostrar");
	const opcoes = document.getElementById("opcoes-mostrar");
	if (!lista || !opcoes || lista.classList.contains("oculto")) return;

	const ctx = contextoMostrar();
	opcoes.replaceChildren();
	if (!ctx) {
		lista.classList.add("oculto");
		return;
	}
	document.getElementById("nota-mostrar").textContent = ctx.nota;

	const ocultas = ctx.obter();
	for (const [chave, rotulo] of window.Cancioneiro.visibilidade.OPCOES[ctx.tipo]) {
		const label = document.createElement("label");
		label.className = "export-opcao";
		const caixa = document.createElement("input");
		caixa.type = "checkbox";
		caixa.dataset.chave = chave;
		caixa.checked = !ocultas.includes(chave);
		caixa.addEventListener("change", () => {
			const escondidas = [...opcoes.querySelectorAll("input[data-chave]")]
				.filter(c => !c.checked).map(c => c.dataset.chave);
			contextoMostrar()?.definir(escondidas);
		});
		label.append(caixa, " " + rotulo);
		opcoes.appendChild(label);
	}
}

function configurarMostrar() {
	const btnMostrar = document.getElementById("btn-mostrar");
	const lista = document.getElementById("lista-mostrar");
	if (!btnMostrar || !lista || btnMostrar.dataset.bindado) return;
	btnMostrar.dataset.bindado = "true";

	btnMostrar.addEventListener("click", () => {
		const abrir = lista.classList.contains("oculto");
		lista.classList.toggle("oculto", !abrir);
		btnMostrar.setAttribute("aria-expanded", String(abrir));
		renderizarMostrar();
	});

	document.getElementById("btn-repor-mostrar")?.addEventListener("click", () => {
		contextoMostrar()?.repor();
		renderizarMostrar();
	});
}

// -----------------------------------------------------------------------------
// Folhas privadas: exportar, importar e reciclagem local
// -----------------------------------------------------------------------------

function atualizarListaFolhasSeNaInicial() {
	const route = typeof getRoute === "function" ? getRoute() : { path: "/" };
	if (route.path === "/" && typeof carregarFolhas === "function") carregarFolhas();
}

function dataCurta(iso) {
	return new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
}

function renderizarReciclagemPrivadas() {
	const lista = document.getElementById("lista-reciclagem-privadas");
	if (!lista) return;
	lista.innerHTML = "";
	const itens = window.Cancioneiro.folhas.listarReciclagem();
	if (itens.length === 0) {
		const vazio = document.createElement("li");
		vazio.className = "painel-nota";
		vazio.textContent = "A reciclagem está vazia.";
		lista.appendChild(vazio);
		return;
	}
	for (const item of itens) {
		const li = document.createElement("li");
		const info = document.createElement("div");
		const titulo = document.createElement("strong");
		titulo.textContent = item.folha.titulo || "Sem título";
		const datas = document.createElement("span");
		datas.className = "painel-nota";
		datas.textContent = `Apagada a ${dataCurta(item.apagadaEm)} · sai da reciclagem a ${dataCurta(item.expiraEm)}`;
		info.append(titulo, document.createElement("br"), datas);

		const botoes = document.createElement("div");
		botoes.className = "painel-botoes-linha";
		const restaurar = document.createElement("button");
		restaurar.className = "btn-normal btn-texto";
		restaurar.textContent = "Restaurar";
		restaurar.addEventListener("click", () => {
			if (window.Cancioneiro.folhas.restaurarDaReciclagem(item.folha.id)) {
				renderizarReciclagemPrivadas();
				atualizarListaFolhasSeNaInicial();
			}
		});
		const apagar = document.createElement("button");
		apagar.className = "btn-normal btn-texto btn-apagar";
		apagar.textContent = "Apagar de vez";
		apagar.addEventListener("click", () => {
			if (confirm(`Apagar "${item.folha.titulo || "Sem título"}" definitivamente? Esta ação não pode ser desfeita.`)) {
				window.Cancioneiro.folhas.apagarDaReciclagem(item.folha.id);
				renderizarReciclagemPrivadas();
			}
		});
		botoes.append(restaurar, apagar);
		li.append(info, botoes);
		lista.appendChild(li);
	}
}

function configurarFolhasPrivadas() {
	const btnExportar = document.getElementById("btn-exportar-privadas");
	if (btnExportar && !btnExportar.dataset.bindado) {
		btnExportar.dataset.bindado = "true";
		btnExportar.addEventListener("click", () => {
			const dados = window.Cancioneiro.folhas.exportarPrivadas();
			if (dados.folhas.length === 0) {
				alert("Não há folhas privadas neste dispositivo.");
				return;
			}
			const blob = new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" });
			const a = document.createElement("a");
			a.href = URL.createObjectURL(blob);
			a.download = `cancioneiro-folhas-privadas-${new Date().toISOString().slice(0, 10)}.json`;
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 10000);
		});
	}

	const btnImportar = document.getElementById("btn-importar-privadas");
	const inputImportar = document.getElementById("input-importar-privadas");
	if (btnImportar && inputImportar && !btnImportar.dataset.bindado) {
		btnImportar.dataset.bindado = "true";
		btnImportar.addEventListener("click", () => inputImportar.click());
		inputImportar.addEventListener("change", async () => {
			const ficheiro = inputImportar.files?.[0];
			inputImportar.value = "";
			if (!ficheiro) return;
			let dados;
			try {
				dados = JSON.parse(await ficheiro.text());
			} catch {
				alert("Não foi possível ler o ficheiro (não é um ficheiro de exportação válido).");
				return;
			}
			const resultado = window.Cancioneiro.folhas.importarPrivadas(dados);
			if (!resultado.sucesso) {
				alert(resultado.erro);
				return;
			}
			alert(`Folhas importadas: ${resultado.importadas}.` +
				(resultado.ignoradas ? ` Ignoradas (já existiam iguais ou inválidas): ${resultado.ignoradas}.` : ""));
			atualizarListaFolhasSeNaInicial();
		});
	}

	const btnReciclagem = document.getElementById("btn-reciclagem-privadas");
	if (btnReciclagem && !btnReciclagem.dataset.bindado) {
		btnReciclagem.dataset.bindado = "true";
		btnReciclagem.addEventListener("click", () => {
			const lista = document.getElementById("lista-reciclagem-privadas");
			const abrir = lista.classList.contains("oculto");
			lista.classList.toggle("oculto", !abrir);
			if (abrir) renderizarReciclagemPrivadas();
		});
	}
}

document.addEventListener("painel-pronto", configurarPainelDefinicoes);
// A sessão de admin é reposta pelo Firebase de forma assíncrona: atualiza botões e elementos .admin
document.addEventListener("admin-alterado", configurarPainelDefinicoes);
// O router avisa depois de mudar de página (não no "hashchange", que pode ser cancelado)
document.addEventListener("pagina-alterada", () => {
	if (!window.Cancioneiro.painelPronto) return;
	document.getElementById("lista-mostrar")?.classList.add("oculto");
	document.getElementById("btn-mostrar")?.setAttribute("aria-expanded", "false");
	configurarPainelDefinicoes();
});