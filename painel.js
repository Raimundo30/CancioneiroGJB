// painel.js — Painel de definições (o botão ⚙ de todas as páginas)
// O HTML está aqui (antes era o painel.html, descarregado à parte depois de a página abrir).

import { getRoute, navigate } from "./router.js";
import { dbApi } from "./db-init.js";
import * as folhas from "./folhas.js";
import { preferencias, visibilidade } from "./preferencias.js";
import { criarCaixa } from "./ui.js";
import {
	estadoFolha, guardarPrefsLocais, predefinicaoOcultarFolha, ocultarAtualFolha, definirOcultarFolha
} from "./folha.js";

const HTML_PAINEL = `
	<!-- Definições gerais -->
	<div id="painel-definicoes-gerais">
		<div class="definicao-grupo">
			<label>Acordes</label>
			<div class="opcoes-toggle">
				<button class="opcao-toggle" data-pref="mostrarAcordes" data-valor="true">Mostrar</button>
				<button class="opcao-toggle" data-pref="mostrarAcordes" data-valor="false">Ocultar</button>
			</div>
		</div>
		<div class="definicao-grupo">
			<label>Notação de acordes</label>
			<div class="opcoes-toggle">
				<button class="opcao-toggle" data-pref="notacao" data-valor="anglo">CDEFGAB</button>
				<button class="opcao-toggle" data-pref="notacao" data-valor="latino">DóRéMi</button>
			</div>
		</div>
	</div>

	<!-- Visualização -->
	<div id="painel-definicoes-visualizacao">
		<hr class="painel-separador">
		<div class="painel-secao-titulo">Visualização</div>

		<div class="definicao-grupo toggle">
			<span>Full Screen</span>
			<label class="switch">
				<input type="checkbox" id="toggle-fullscreen">
				<span class="slider round"></span>
			</label>
		</div>

		<div class="definicao-grupo toggle folha">
			<span>Ver por página</span>
			<label class="switch">
				<input type="checkbox" id="toggle-verPaginas">
				<span class="slider round"></span>
			</label>
		</div>

		<!-- Mostrar: o que se vê além da letra e dos acordes (lista preenchida em renderizarMostrar) -->
		<div class="definicao-grupo folha cantico editor-folha" id="grupo-mostrar">
			<button class="btn-normal btn-texto" id="btn-mostrar" aria-expanded="false">Mostrar…</button>
			<div id="lista-mostrar" class="lista-mostrar oculto">
				<p class="painel-nota" id="nota-mostrar"></p>
				<div class="export-opcoes" id="opcoes-mostrar"></div>
				<div class="painel-botoes-linha">
					<button class="btn-normal btn-texto" id="btn-repor-mostrar">Repor</button>
				</div>
			</div>
		</div>
	</div>

	<!-- Folhas privadas: cópia num ficheiro e reciclagem local -->
	<div id="painel-folhas-privadas">
		<hr class="painel-separador">
		<div class="painel-secao-titulo">Folhas privadas</div>
		<p class="painel-nota">Ficam só neste dispositivo. Exporte uma cópia para não as perder.</p>
		<div class="painel-botoes-linha">
			<button class="btn-normal btn-texto" id="btn-exportar-privadas">Exportar</button>
			<button class="btn-normal btn-texto" id="btn-importar-privadas">Importar</button>
			<input type="file" id="input-importar-privadas" accept=".json,application/json" hidden>
		</div>
		<div class="painel-botoes-linha">
			<button class="btn-normal btn-texto" id="btn-reciclagem-privadas">Reciclagem</button>
		</div>
		<ul id="lista-reciclagem-privadas" class="lista-reciclagem oculto"></ul>
	</div>

	<!-- Admin -->
	<div id="painel-definicoes-admin">
		<hr class="painel-separador">

		<div class="definicao-grupo toggle">
			<span>Admin</span>
			<label class="switch">
				<input type="checkbox" id="toggle-admin">
				<span class="slider round"></span>
			</label>
		</div>

		<div class="admin oculto">
			<div id="novo-cantico">
				<button class="btn-normal btn-texto" id="btn-novo-cantico">Adicionar Novo Cântico</button>
			</div>

			<!-- Apagar cântico: move-o para a reciclagem (bin-canticos) -->
			<div id="apagar-cantico" class="cantico">
				<button class="btn-normal btn-texto" id="btn-apagar-cantico">Apagar Cântico</button>
			</div>

			<!-- Pacote de cânticos: verifica-se sozinho em cada sessão de admin; isto força a reconstrução -->
			<div id="reconstruir-pacote">
				<button class="btn-normal btn-texto" id="btn-reconstruir-pacote" title="Volta a copiar todos os cânticos para o pacote que os visitantes leem">Reconstruir pacote de cânticos</button>
			</div>
		</div>
	</div>
`;

// O painel é criado uma vez e fica na página (escondido quando fechado)
const caixa = criarCaixa({ titulo: "Definições", conteudo: HTML_PAINEL, lateral: true, manter: true, id: "painel-definicoes" });
const painel = caixa.corpo;
const $ = (seletor) => painel.querySelector(seletor);

function abrirPainel() {
	atualizarBotoes();
	caixa.abrir();
}

function fecharPainel() {
	caixa.fechar();
}

// O botão ⚙ está no cabeçalho de cada página (que muda): um só clique delegado
document.addEventListener("click", (e) => {
	if (e.target.closest("#btn-definicoes")) abrirPainel();
});

// -----------------------------------------------------------------------------
// Estado dos botões (ao abrir, ao mudar de página e quando o admin entra ou sai)
// -----------------------------------------------------------------------------

function atualizarBotoes() {
	const route = getRoute();
	const ehFolha = route.path === "/folha";
	const ehCantico = route.path === "/cantico";
	const ehEditorFolha = route.path === "/editor-folha";

	painel.querySelectorAll(".opcao-toggle[data-pref][data-valor]").forEach((btn) => {
		const atual = preferencias.obter(btn.dataset.pref);
		btn.classList.toggle("ativo", String(atual) === String(btn.dataset.valor));
	});

	const adminAutenticado = dbApi.isAdminAuthenticated();
	$("#toggle-admin").checked = adminAutenticado;
	// Elementos só de admin, no painel e na página (ex.: o ✎ do cântico)
	document.querySelectorAll(".admin").forEach(el => el.classList.toggle("oculto", !adminAutenticado));

	$("#toggle-fullscreen").checked = Boolean(document.fullscreenElement);

	// Mostra só os elementos que fazem sentido na página atual
	painel.querySelectorAll(".folha, .cantico, .editor-folha").forEach((elemento) => {
		const visivel = (ehFolha && elemento.classList.contains("folha")) ||
			(ehCantico && elemento.classList.contains("cantico")) ||
			(ehEditorFolha && elemento.classList.contains("editor-folha"));
		elemento.classList.toggle("oculto", !visivel);
	});

	$("#toggle-verPaginas").checked = Boolean(estadoFolha.folha?.verPaginas);

	renderizarMostrar();
}

// -----------------------------------------------------------------------------
// Ligações (uma só vez: o painel não é recriado)
// -----------------------------------------------------------------------------

painel.querySelectorAll(".opcao-toggle[data-pref][data-valor]").forEach((btn) => {
	btn.addEventListener("click", () => {
		preferencias.definir(btn.dataset.pref, btn.dataset.valor);
		atualizarBotoes();
	});
});

$("#toggle-admin").addEventListener("click", async () => {
	const toggleAdmin = $("#toggle-admin");
	if (toggleAdmin.checked) {
		const resultado = await dbApi.authAdmin();
		if (!resultado.sucesso) toggleAdmin.checked = false;
	} else {
		await dbApi.logoutAdmin();
	}
	atualizarBotoes();
	document.dispatchEvent(new CustomEvent("admin-alterado", { detail: { autenticado: toggleAdmin.checked } }));
});

$("#toggle-fullscreen").addEventListener("change", async () => {
	const toggle = $("#toggle-fullscreen");
	try {
		if (toggle.checked) {
			await document.documentElement.requestFullscreen();
		} else if (document.fullscreenElement) {
			await document.exitFullscreen();
		}
	} catch (erro) {
		console.error("Erro ao alternar fullscreen:", erro);
		toggle.checked = Boolean(document.fullscreenElement);
	}
	atualizarBotoes();
});

$("#toggle-verPaginas").addEventListener("change", () => {
	const valor = Boolean($("#toggle-verPaginas").checked);
	if (estadoFolha.folha) {
		estadoFolha.folha.verPaginas = valor;
		guardarPrefsLocais(estadoFolha.folha);
	}
	document.dispatchEvent(new CustomEvent("preferencia-alterada", { detail: { chave: "verPaginas", valor } }));
});

$("#btn-novo-cantico").addEventListener("click", () => {
	if (dbApi.isAdminAuthenticated()) {
		navigate("/editor-cantico");
		fecharPainel();
	} else {
		alert("Apenas administradores podem criar novos cânticos");
	}
});

$("#btn-apagar-cantico").addEventListener("click", async () => {
	if (!dbApi.isAdminAuthenticated()) {
		alert("Apenas administradores podem apagar cânticos");
		return;
	}
	const canticoId = getRoute().params.get("id");
	if (!confirm("Tem a certeza que deseja apagar este cântico com ID " + canticoId + "? Esta ação não pode ser desfeita. Prima OK para confirmar.")) return;
	const result = await dbApi.apagarCantico(canticoId);
	if (result.sucesso) {
		alert("Cântico apagado com sucesso.");
		fecharPainel();
		navigate("/");
	} else {
		alert("Erro ao apagar o cântico: " + result.mensagem);
	}
});

$("#btn-reconstruir-pacote").addEventListener("click", async () => {
	const btn = $("#btn-reconstruir-pacote");
	if (!dbApi.isAdminAuthenticated()) {
		alert("Apenas administradores podem reconstruir o pacote de cânticos");
		return;
	}
	const textoOriginal = btn.textContent;
	btn.disabled = true;
	btn.textContent = "A reconstruir…";
	const resultado = await dbApi.verificarPacote(true);
	btn.disabled = false;
	btn.textContent = textoOriginal;
	if (resultado.sucesso) {
		alert(`Pacote reconstruído com ${resultado.total} cânticos.`);
	} else {
		alert("Erro ao reconstruir o pacote: " + resultado.erro);
	}
});

// -----------------------------------------------------------------------------
// Menu "Mostrar": o que se vê além da letra e dos acordes
//   Cântico: uma escolha para todos os cânticos, neste dispositivo.
//   Folha: a escolha deste dispositivo para esta folha; "Repor" volta à predefinição da folha.
//   Editor da folha: a predefinição da folha (o que todos veem ao abrir).
// -----------------------------------------------------------------------------

function contextoMostrar() {
	const route = getRoute();

	if (route.path === "/cantico") {
		return {
			tipo: "cantico",
			nota: "Vale para todos os cânticos, neste dispositivo.",
			obter: () => visibilidade.normalizar(preferencias.obter("ocultarCantico"), "cantico") || [],
			definir: (lista) => preferencias.definir("ocultarCantico", lista),
			repor: () => preferencias.definir("ocultarCantico", [])
		};
	}
	if (route.path === "/folha" && estadoFolha.folha) {
		return {
			tipo: "folha",
			nota: "Só neste dispositivo. “Repor” volta ao que está definido na folha.",
			obter: ocultarAtualFolha,
			definir: definirOcultarFolha,
			repor: () => definirOcultarFolha(null)
		};
	}
	if (route.path === "/editor-folha" && estadoFolha.folha) {
		const gravar = (lista) => {
			estadoFolha.folha.ocultar = visibilidade.normalizar(lista, "folha");
			folhas.guardar(estadoFolha.folha);
		};
		return {
			tipo: "folha",
			nota: "O que todos veem ao abrir esta folha. Cada pessoa pode mudar no seu dispositivo.",
			obter: () => predefinicaoOcultarFolha(estadoFolha.folha),
			definir: gravar,
			repor: () => gravar([...visibilidade.OCULTAS_FOLHA_POR_OMISSAO])
		};
	}
	return null;
}

function renderizarMostrar() {
	const lista = $("#lista-mostrar");
	const opcoes = $("#opcoes-mostrar");
	if (lista.classList.contains("oculto")) return;

	const ctx = contextoMostrar();
	opcoes.replaceChildren();
	if (!ctx) {
		lista.classList.add("oculto");
		return;
	}
	$("#nota-mostrar").textContent = ctx.nota;

	const ocultas = ctx.obter();
	for (const [chave, rotulo] of visibilidade.OPCOES[ctx.tipo]) {
		const label = document.createElement("label");
		label.className = "export-opcao";
		const caixaOpcao = document.createElement("input");
		caixaOpcao.type = "checkbox";
		caixaOpcao.dataset.chave = chave;
		caixaOpcao.checked = !ocultas.includes(chave);
		caixaOpcao.addEventListener("change", () => {
			const escondidas = [...opcoes.querySelectorAll("input[data-chave]")]
				.filter(c => !c.checked).map(c => c.dataset.chave);
			contextoMostrar()?.definir(escondidas);
		});
		label.append(caixaOpcao, " " + rotulo);
		opcoes.appendChild(label);
	}
}

$("#btn-mostrar").addEventListener("click", () => {
	const lista = $("#lista-mostrar");
	const abrir = lista.classList.contains("oculto");
	lista.classList.toggle("oculto", !abrir);
	$("#btn-mostrar").setAttribute("aria-expanded", String(abrir));
	renderizarMostrar();
});

$("#btn-repor-mostrar").addEventListener("click", () => {
	contextoMostrar()?.repor();
	renderizarMostrar();
});

// -----------------------------------------------------------------------------
// Folhas privadas: exportar, importar e reciclagem local
// -----------------------------------------------------------------------------

// A página inicial volta a mostrar a lista (se estiver aberta)
function avisarFolhasAlteradas() {
	document.dispatchEvent(new CustomEvent("folhas-alteradas"));
}

function dataCurta(iso) {
	return new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
}

function renderizarReciclagemPrivadas() {
	const lista = $("#lista-reciclagem-privadas");
	lista.innerHTML = "";
	const itens = folhas.listarReciclagem();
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
			if (folhas.restaurarDaReciclagem(item.folha.id)) {
				renderizarReciclagemPrivadas();
				avisarFolhasAlteradas();
			}
		});
		const apagar = document.createElement("button");
		apagar.className = "btn-normal btn-texto btn-apagar";
		apagar.textContent = "Apagar de vez";
		apagar.addEventListener("click", () => {
			if (confirm(`Apagar "${item.folha.titulo || "Sem título"}" definitivamente? Esta ação não pode ser desfeita.`)) {
				folhas.apagarDaReciclagem(item.folha.id);
				renderizarReciclagemPrivadas();
			}
		});
		botoes.append(restaurar, apagar);
		li.append(info, botoes);
		lista.appendChild(li);
	}
}

$("#btn-exportar-privadas").addEventListener("click", () => {
	const dados = folhas.exportarPrivadas();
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

$("#btn-importar-privadas").addEventListener("click", () => $("#input-importar-privadas").click());
$("#input-importar-privadas").addEventListener("change", async () => {
	const input = $("#input-importar-privadas");
	const ficheiro = input.files?.[0];
	input.value = "";
	if (!ficheiro) return;
	let dados;
	try {
		dados = JSON.parse(await ficheiro.text());
	} catch {
		alert("Não foi possível ler o ficheiro (não é um ficheiro de exportação válido).");
		return;
	}
	const resultado = folhas.importarPrivadas(dados);
	if (!resultado.sucesso) {
		alert(resultado.erro);
		return;
	}
	alert(`Folhas importadas: ${resultado.importadas}.` +
		(resultado.ignoradas ? ` Ignoradas (já existiam iguais ou inválidas): ${resultado.ignoradas}.` : ""));
	avisarFolhasAlteradas();
});

$("#btn-reciclagem-privadas").addEventListener("click", () => {
	const lista = $("#lista-reciclagem-privadas");
	const abrir = lista.classList.contains("oculto");
	lista.classList.toggle("oculto", !abrir);
	if (abrir) renderizarReciclagemPrivadas();
});

// -----------------------------------------------------------------------------
// Avisos de outras partes da app
// -----------------------------------------------------------------------------

// A sessão de admin é reposta pelo Firebase de forma assíncrona: atualiza os elementos .admin
document.addEventListener("admin-alterado", atualizarBotoes);

// O router avisa depois de mudar de página: a lista "Mostrar" volta a fechar
document.addEventListener("pagina-alterada", () => {
	$("#lista-mostrar").classList.add("oculto");
	$("#btn-mostrar").setAttribute("aria-expanded", "false");
	atualizarBotoes();
});
