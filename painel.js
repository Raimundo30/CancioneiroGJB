// painel.js — Menu ⋮ de todas as páginas (antes: painel de definições ⚙)
// Um só menu: atalhos · "Esta folha" / "Este cântico" · Definições · Folhas privadas (início) · Admin.
// No telemóvel sobe de baixo; em ecrãs largos abre de lado (ui.js: abrirMenu).
// Cada página diz o que tem de seu com definirMenuPagina (ui.js); o resto está aqui.

import { getRoute, navigate } from "./router.js";
import { dbApi } from "./db-init.js";
import * as folhas from "./folhas.js";
import { preferencias, visibilidade } from "./preferencias.js";
import {
	abrirMenu, menuPagina, alternarEcraInteiro, mudarTamanhoLetra, reporTamanhoLetra,
	descreverTamanhoLetra, limitesTamanhoLetra, avisar, confirmar, notificar
} from "./ui.js";
import { estadoFolha, predefinicaoOcultarFolha, ocultarAtualFolha, definirOcultarFolha } from "./folha.js";

let menu = null;
const abertos = { mostrar: false, reciclagem: false }; // partes que se abrem dentro do menu

function abrir() {
	if (menu?.aberta) return;
	abertos.mostrar = false;
	abertos.reciclagem = false;
	menu = abrirMenu({ titulo: "Menu", conteudo: construir(), id: "menu-pagina", aoFechar: () => { menu = null; } });
}

function fechar() {
	return menu?.fechar() ?? Promise.resolve();
}

/** Volta a desenhar o menu aberto (depois de uma escolha), sem perder o sítio do scroll */
function redesenhar() {
	if (!menu?.aberta) return;
	const scroll = menu.corpo.scrollTop;
	menu.corpo.replaceChildren(construir());
	menu.corpo.scrollTop = scroll;
}

// O ⋮ está na barra de cada página (que muda): um só clique delegado. Os editores ainda têm o ⚙.
document.addEventListener("click", (e) => {
	if (e.target.closest("#btn-menu, #btn-definicoes")) abrir();
});

// -----------------------------------------------------------------------------
// Peças do menu
// -----------------------------------------------------------------------------

function el(tag, classe, texto) {
	const e = document.createElement(tag);
	if (classe) e.className = classe;
	if (texto !== undefined) e.textContent = texto;
	return e;
}

function subtitulo(texto) {
	return el("div", "menu-sub-t", texto);
}

/** Linha do menu. acao: clique na linha toda; direita: elemento à direita (interruptor, botões…) */
function opcao({ icone = "", texto, sub = "", acao = null, direita = null, perigo = false, seta = false, expandida = null }) {
	const linha = el(acao ? "button" : "div", "menu-opcao" + (perigo ? " perigo" : ""));
	if (acao) {
		linha.type = "button";
		linha.addEventListener("click", acao);
	}
	if (expandida !== null) linha.setAttribute("aria-expanded", String(expandida));
	const esquerda = el("span");
	esquerda.textContent = (icone ? icone + " " : "") + texto;
	if (sub) esquerda.appendChild(el("small", "", sub));
	linha.appendChild(esquerda);
	if (direita) linha.appendChild(direita);
	else if (seta) linha.appendChild(el("span", "menu-seta", expandida ? "⌃" : "›"));
	return linha;
}

/** Botões lado a lado; o ativo tem aria-pressed */
function segmentado(opcoes, ativo, aoEscolher, largo = false) {
	const grupo = el("div", "segmentado" + (largo ? " largo" : ""));
	grupo.setAttribute("role", "group");
	for (const [valor, texto] of opcoes) {
		const b = el("button", "", texto);
		b.type = "button";
		b.setAttribute("aria-pressed", String(String(valor) === String(ativo)));
		b.addEventListener("click", (e) => {
			e.stopPropagation();
			aoEscolher(valor);
		});
		grupo.appendChild(b);
	}
	return grupo;
}

function interruptor(ligado, rotulo, aoMudar) {
	const b = el("button", "interruptor");
	b.type = "button";
	b.setAttribute("role", "switch");
	b.setAttribute("aria-checked", String(Boolean(ligado)));
	b.setAttribute("aria-label", rotulo);
	b.addEventListener("click", (e) => {
		e.stopPropagation();
		aoMudar(b.getAttribute("aria-checked") !== "true");
	});
	return b;
}

function botaoTexto(texto, acao, classe = "btn-secundario") {
	const b = el("button", classe, texto);
	b.type = "button";
	b.addEventListener("click", acao);
	return b;
}

// -----------------------------------------------------------------------------
// O menu
// -----------------------------------------------------------------------------

function construir() {
	const route = getRoute();
	const pagina = menuPagina() || {};
	const raiz = el("div");

	// 1. Atalhos: ecrã inteiro (todas as páginas) e os da página (Partilhar, PDF…)
	const atalhos = [];
	if (document.fullscreenEnabled) {
		const dentro = Boolean(document.fullscreenElement);
		atalhos.push({ icone: "⛶", texto: dentro ? "Sair do ecrã inteiro" : "Ecrã inteiro", ativo: dentro, acao: alternarEcraInteiro });
	}
	atalhos.push(...(pagina.atalhos || []));
	if (atalhos.length) {
		const zona = el("div", "menu-atalhos");
		for (const a of atalhos) {
			const b = el("button", "menu-atalho" + (a.ativo ? " ativo" : ""));
			b.type = "button";
			b.append(el("span", "", a.icone), document.createTextNode(a.texto));
			b.addEventListener("click", async () => { await fechar(); a.acao(); });
			zona.appendChild(b);
		}
		raiz.appendChild(zona);
	}

	// 2. Esta folha / Este cântico
	const ctxMostrar = contextoMostrar();
	const opcoesPagina = pagina.seccao?.opcoes || [];
	if (opcoesPagina.length || ctxMostrar) {
		raiz.appendChild(subtitulo(pagina.seccao?.titulo || (route.path === "/cantico" ? "Este cântico" : "Esta folha")));
		if (ctxMostrar) {
			raiz.appendChild(opcao({
				icone: "👁", texto: "Mostrar…", sub: ctxMostrar.resumo, seta: true, expandida: abertos.mostrar,
				acao: () => { abertos.mostrar = !abertos.mostrar; redesenhar(); }
			}));
			if (abertos.mostrar) raiz.appendChild(construirMostrar(ctxMostrar));
		}
		for (const o of opcoesPagina) {
			if (o.visivel === false) continue;
			raiz.appendChild(opcao({ ...o, acao: async () => { await fechar(); o.acao(); } }));
		}
	}

	// 3. Definições
	raiz.appendChild(subtitulo("Definições"));
	raiz.appendChild(segmentado(
		[["auto", "Automático"], ["claro", "Claro"], ["escuro", "Escuro"]],
		preferencias.obter("tema") || "auto",
		(v) => { preferencias.definir("tema", v); redesenhar(); },
		true
	));
	raiz.appendChild(opcao({
		texto: "Notação",
		direita: segmentado([["anglo", "C D E"], ["latino", "Dó Ré Mi"]], preferencias.obter("notacao"),
			(v) => { preferencias.definir("notacao", v); redesenhar(); })
	}));
	raiz.appendChild(opcao({
		texto: "Acordes",
		direita: interruptor(preferencias.obter("mostrarAcordes"), "Mostrar acordes",
			(v) => { preferencias.definir("mostrarAcordes", v); redesenhar(); })
	}));
	const limites = limitesTamanhoLetra();
	const tamanho = el("div", "tamanho");
	const menos = botaoTexto("A−", (e) => { e.stopPropagation(); mudarTamanhoLetra(-1); redesenhar(); }, "");
	const mais = botaoTexto("A+", (e) => { e.stopPropagation(); mudarTamanhoLetra(1); redesenhar(); }, "");
	menos.title = "Letra mais pequena";
	mais.title = "Letra maior";
	menos.disabled = limites.minimo;
	mais.disabled = limites.maximo;
	tamanho.append(menos, mais);
	// Numa folha, A− A+ e os dois dedos mudam só o cântico à vista (fica guardado neste dispositivo)
	const subTamanho = limites.porCantico
		? descreverTamanhoLetra() + (limites.proprio ? "" : " · muda só este cântico")
		: descreverTamanhoLetra() + " · também com dois dedos";
	raiz.appendChild(opcao({ texto: "Tamanho da letra", sub: subTamanho, direita: tamanho }));
	if (limites.proprio) {
		raiz.appendChild(opcao({ icone: "↺", texto: "Repor neste cântico", sub: "Volta ao tamanho dos outros cânticos", acao: () => { reporTamanhoLetra(); redesenhar(); } }));
	} else if (limites.escolhido && !limites.porCantico) {
		raiz.appendChild(opcao({ icone: "↺", texto: "Tamanho automático", sub: "Volta a caber na largura do ecrã", acao: () => { reporTamanhoLetra(); redesenhar(); } }));
	}

	// 4. Folhas privadas (só na página inicial)
	if (route.path === "/") {
		raiz.appendChild(subtitulo("Folhas privadas"));
		raiz.appendChild(opcao({ icone: "⤓", texto: "Exportar", sub: "Ficam só neste dispositivo: guarde uma cópia", acao: exportarPrivadas }));
		raiz.appendChild(opcao({ icone: "⤒", texto: "Importar", sub: "De um ficheiro exportado", acao: importarPrivadas }));
		raiz.appendChild(opcao({
			icone: "♻", texto: "Reciclagem", sub: "Folhas apagadas nos últimos 30 dias", seta: true, expandida: abertos.reciclagem,
			acao: () => { abertos.reciclagem = !abertos.reciclagem; redesenhar(); }
		}));
		if (abertos.reciclagem) raiz.appendChild(construirReciclagem());
	}

	// 5. Admin
	const admin = dbApi.isAdminAuthenticated();
	raiz.appendChild(subtitulo("Admin"));
	raiz.appendChild(opcao({
		icone: "🔑", texto: admin ? "Admin" : "Entrar como admin", sub: admin ? "Sessão aberta (acaba ao fim de 8 horas)" : "",
		direita: interruptor(admin, "Admin", alternarAdmin)
	}));
	if (admin) {
		raiz.appendChild(opcao({ icone: "＋", texto: "Novo cântico", acao: async () => { await fechar(); navigate("/editor-cantico"); } }));
		if (route.path === "/cantico") {
			raiz.appendChild(opcao({ icone: "🗑", texto: "Apagar este cântico", sub: "Vai para a reciclagem dos cânticos", perigo: true, acao: apagarCantico }));
		}
		raiz.appendChild(opcao({ icone: "⟳", texto: "Reconstruir pacote de cânticos", sub: "Volta a copiar todos os cânticos para o pacote que os visitantes leem", acao: reconstruirPacote }));
	}

	return raiz;
}

// -----------------------------------------------------------------------------
// Admin
// -----------------------------------------------------------------------------

async function alternarAdmin(ligar) {
	if (ligar) {
		const resultado = await dbApi.authAdmin();
		if (!resultado.sucesso && !resultado.cancelado) await avisar(resultado.erro || "Não foi possível entrar.");
		if (resultado.sucesso) notificar("Sessão de admin aberta");
	} else {
		await dbApi.logoutAdmin();
		notificar("Saiu de admin");
	}
	atualizarAdmin();
	redesenhar();
	document.dispatchEvent(new CustomEvent("admin-alterado", { detail: { autenticado: dbApi.isAdminAuthenticated() } }));
}

async function apagarCantico() {
	if (!dbApi.isAdminAuthenticated()) return;
	const canticoId = getRoute().params.get("id");
	const sim = await confirmar({
		titulo: "Apagar este cântico?",
		mensagem: `O cântico "${document.querySelector(".pagina-titulo")?.textContent || canticoId}" vai para a reciclagem dos cânticos e deixa de aparecer na app.`,
		botao: "Apagar",
		perigo: true
	});
	if (!sim) return;
	const resultado = await dbApi.apagarCantico(canticoId);
	if (resultado.sucesso) {
		await fechar();
		notificar("Cântico apagado");
		navigate("/");
	} else {
		await avisar("Erro ao apagar o cântico: " + resultado.mensagem);
	}
}

async function reconstruirPacote() {
	if (!dbApi.isAdminAuthenticated()) return;
	notificar("A reconstruir o pacote…", 4000);
	const resultado = await dbApi.verificarPacote(true);
	if (resultado.sucesso) await avisar(`Pacote reconstruído com ${resultado.total} cânticos.`);
	else await avisar("Erro ao reconstruir o pacote: " + resultado.erro);
}

/** Elementos só de admin na página (classe .admin) */
function atualizarAdmin() {
	const admin = dbApi.isAdminAuthenticated();
	document.querySelectorAll("#app .admin").forEach(e => e.classList.toggle("oculto", !admin));
}

// -----------------------------------------------------------------------------
// Menu "Mostrar": o que se vê além da letra e dos acordes
//   Cântico: uma escolha para todos os cânticos, neste dispositivo.
//   Folha: a escolha deste dispositivo para esta folha; "Repor" volta à predefinição da folha.
//   Editor da folha: a predefinição da folha (o que todos veem ao abrir).
// -----------------------------------------------------------------------------

function contextoMostrar() {
	const route = getRoute();
	const resumo = (obter, tipo) => {
		const n = visibilidade.OPCOES[tipo].length - obter().length;
		return `${n} de ${visibilidade.OPCOES[tipo].length} à vista`;
	};

	if (route.path === "/cantico") {
		const obter = () => visibilidade.normalizar(preferencias.obter("ocultarCantico"), "cantico") || [];
		return {
			tipo: "cantico",
			nota: "Vale para todos os cânticos, neste dispositivo.",
			resumo: resumo(obter, "cantico"),
			obter,
			definir: (lista) => preferencias.definir("ocultarCantico", lista),
			repor: () => preferencias.definir("ocultarCantico", [])
		};
	}
	if (route.path === "/folha" && estadoFolha.folha) {
		return {
			tipo: "folha",
			nota: "Só neste dispositivo. “Repor” volta ao que está definido na folha.",
			resumo: resumo(ocultarAtualFolha, "folha"),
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
		const obter = () => predefinicaoOcultarFolha(estadoFolha.folha);
		return {
			tipo: "folha",
			nota: "O que todos veem ao abrir esta folha. Cada pessoa pode mudar no seu dispositivo.",
			resumo: resumo(obter, "folha"),
			obter,
			definir: gravar,
			repor: () => gravar([...visibilidade.OCULTAS_FOLHA_POR_OMISSAO])
		};
	}
	return null;
}

function construirMostrar(ctx) {
	const zona = el("div", "menu-dentro");
	zona.appendChild(el("p", "painel-nota", ctx.nota));
	const ocultas = ctx.obter();
	for (const [chave, rotulo] of visibilidade.OPCOES[ctx.tipo]) {
		const label = el("label");
		const caixa = document.createElement("input");
		caixa.type = "checkbox";
		caixa.dataset.chave = chave;
		caixa.checked = !ocultas.includes(chave);
		caixa.addEventListener("change", () => {
			const escondidas = [...zona.querySelectorAll("input[data-chave]")]
				.filter(c => !c.checked).map(c => c.dataset.chave);
			contextoMostrar()?.definir(escondidas);
		});
		label.append(caixa, document.createTextNode(rotulo));
		zona.appendChild(label);
	}
	const botoes = el("div", "menu-botoes");
	botoes.appendChild(botaoTexto("Repor", () => { contextoMostrar()?.repor(); redesenhar(); }));
	zona.appendChild(botoes);
	return zona;
}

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

function construirReciclagem() {
	const zona = el("div", "menu-dentro");
	const itens = folhas.listarReciclagem();
	if (itens.length === 0) {
		zona.appendChild(el("p", "painel-nota", "A reciclagem está vazia."));
		return zona;
	}
	const lista = el("ul", "lista-reciclagem");
	for (const item of itens) {
		const li = el("li");
		const titulo = item.folha.titulo || "Sem título";
		li.append(el("strong", "", titulo), el("p", "painel-nota", `Apagada a ${dataCurta(item.apagadaEm)} · sai a ${dataCurta(item.expiraEm)}`));
		const botoes = el("div", "menu-botoes");
		botoes.appendChild(botaoTexto("Restaurar", () => {
			if (folhas.restaurarDaReciclagem(item.folha.id)) {
				notificar(`"${titulo}" restaurada`);
				avisarFolhasAlteradas();
				redesenhar();
			}
		}));
		botoes.appendChild(botaoTexto("Apagar de vez", async () => {
			const sim = await confirmar({
				titulo: "Apagar de vez?",
				mensagem: `"${titulo}" é apagada definitivamente deste dispositivo. Não dá para desfazer.`,
				botao: "Apagar de vez",
				perigo: true
			});
			if (!sim) return;
			folhas.apagarDaReciclagem(item.folha.id);
			redesenhar();
		}));
		li.appendChild(botoes);
		lista.appendChild(li);
	}
	zona.appendChild(lista);
	return zona;
}

async function exportarPrivadas() {
	const dados = folhas.exportarPrivadas();
	if (dados.folhas.length === 0) {
		await avisar("Não há folhas privadas neste dispositivo.");
		return;
	}
	const blob = new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" });
	const a = document.createElement("a");
	a.href = URL.createObjectURL(blob);
	a.download = `cancioneiro-folhas-privadas-${new Date().toISOString().slice(0, 10)}.json`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function importarPrivadas() {
	const input = document.createElement("input");
	input.type = "file";
	input.accept = ".json,application/json";
	input.addEventListener("change", async () => {
		const ficheiro = input.files?.[0];
		if (!ficheiro) return;
		let dados;
		try {
			dados = JSON.parse(await ficheiro.text());
		} catch {
			await avisar("Não foi possível ler o ficheiro (não é um ficheiro de exportação válido).");
			return;
		}
		const resultado = folhas.importarPrivadas(dados);
		if (!resultado.sucesso) {
			await avisar(resultado.erro);
			return;
		}
		await avisar(`Folhas importadas: ${resultado.importadas}.` +
			(resultado.ignoradas ? ` Ignoradas (já existiam iguais ou inválidas): ${resultado.ignoradas}.` : ""));
		avisarFolhasAlteradas();
	});
	input.click();
}

// -----------------------------------------------------------------------------
// Avisos de outras partes da app
// -----------------------------------------------------------------------------

// A sessão de admin é reposta pelo Firebase de forma assíncrona: atualiza os elementos .admin
document.addEventListener("admin-alterado", () => { atualizarAdmin(); redesenhar(); });
document.addEventListener("pagina-alterada", atualizarAdmin);
document.addEventListener("fullscreenchange", redesenhar);
