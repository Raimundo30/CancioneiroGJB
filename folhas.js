// folhas.js — Repositório de folhas: o ÚNICO sítio que sabe onde cada folha está guardada.
//   Privadas:     neste dispositivo (localStorage), com reciclagem local de 30 dias.
//   Partilhadas:  na base de dados; este dispositivo lembra as que abriu (para a página inicial).
//   Públicas:     na base de dados; todos as veem.
// As páginas pedem, gravam e apagam folhas daqui, sem verificar o tipo.

import { dbApi } from "./db-init.js";

export const MOMENTOS_BASE = [
	{ id: "entrada",             label: "Entrada" },
	{ id: "ato-penitencial",     label: "Ato Penitencial" },
	{ id: "aclamacao-evangelho", label: "Aclamação do Evangelho" },
	{ id: "ofertorio",           label: "Ofertório" },
	{ id: "santo",               label: "Santo" },
	{ id: "cordeiro",            label: "Cordeiro" },
	{ id: "comunhao",            label: "Comunhão" },
	{ id: "acao-gracas",         label: "Ação de Graças" },
	{ id: "final",               label: "Final" }
];

const KEY_PRIVADAS = "folhas_privadas";
const KEY_PARTILHADAS = "folhas_partilhadas";   // IDs das partilhadas abertas neste dispositivo
const KEY_RECUPERACAO = "folhas_privadas_recuperacao";
const KEY_RECICLAGEM = "folhas_privadas_reciclagem";
const KEY_ANTIGA = "cancioneiro_folhas";        // formato muito antigo (migrado ao listar)
const PREFIXO_PREFS = "prefs_folha_";           // preferências deste dispositivo por folha
const DIAS_RECICLAGEM = 30;

// =============================================================================
// Armazenamento local (localStorage)
// =============================================================================

// Lê uma lista do localStorage. Se o conteúdo estiver corrompido, guarda-o à parte
// (para não ser apagado pela gravação seguinte) e começa uma lista vazia.

// Avisos: as janelas da app (o router põe-nas no dbApi); sem elas, as do browser
function avisar(mensagem) {
	return typeof dbApi.avisar === "function" ? dbApi.avisar(mensagem) : alert(mensagem);
}
function lerLista(chave) {
	const guardado = localStorage.getItem(chave);
	if (!guardado) return [];
	try {
		const lista = JSON.parse(guardado);
		if (Array.isArray(lista)) return lista;
		throw new Error("não é uma lista");
	} catch (erro) {
		console.error(`Dados corrompidos em ${chave}:`, erro);
		const chaveCopia = `${KEY_RECUPERACAO}_${chave}`;
		if (!localStorage.getItem(chaveCopia)) {
			try { localStorage.setItem(chaveCopia, guardado); } catch { /* sem espaço */ }
		}
		localStorage.removeItem(chave);
		avisar("Os dados das folhas privadas neste dispositivo estavam danificados. " +
			"Foi guardada uma cópia do conteúdo antigo (" + chaveCopia + ") para tentar recuperá-lo.");
		return [];
	}
}

// Grava uma lista no localStorage. Devolve false (e avisa) se não houver espaço.
function gravarLista(chave, lista) {
	try {
		localStorage.setItem(chave, JSON.stringify(lista));
		return true;
	} catch (erro) {
		console.error(`Não foi possível gravar ${chave}:`, erro);
		avisar("Não foi possível guardar neste dispositivo (o espaço de armazenamento do browser pode estar cheio). " +
			"A última alteração não foi gravada.");
		return false;
	}
}

function carregarPrivadas() {
	return lerLista(KEY_PRIVADAS).map(f => ({ ...f, tipo: "privada" }));
}

function guardarPrivadas(folhas) {
	return gravarLista(KEY_PRIVADAS, folhas);
}

// Pede ao browser para não apagar estes dados quando precisar de espaço (pode recusar)
function pedirArmazenamentoPersistente() {
	try {
		navigator.storage?.persisted?.().then(jaPersistente => {
			if (!jaPersistente) navigator.storage.persist?.();
		}).catch(() => {});
	} catch { /* não suportado */ }
}

function gerarId() {
	return "f" + ([1e7] + -1e3 + -4e3 + -8e3 + -1e11)
		.replace(/[018]/g, c =>
			(c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)
		);
}

// Folhas no formato muito antigo: junta-as às privadas (uma vez)
function migrarFormatoAntigo() {
	const antigas = localStorage.getItem(KEY_ANTIGA);
	if (!antigas) return;
	try {
		const lista = JSON.parse(antigas).map(f => ({ ...f, tipo: "privada" }));
		if (guardarPrivadas([...lerLista(KEY_PRIVADAS), ...lista])) localStorage.removeItem(KEY_ANTIGA);
	} catch (erro) {
		console.error("Não foi possível migrar as folhas antigas:", erro);
	}
}

// =============================================================================
// Partilhadas lembradas neste dispositivo
// =============================================================================

export function partilhadasLembradas() {
	try {
		const lista = JSON.parse(localStorage.getItem(KEY_PARTILHADAS) || "[]");
		return Array.isArray(lista) ? lista : [];
	} catch {
		return [];
	}
}

export function lembrarPartilhada(id) {
	const lista = partilhadasLembradas();
	if (!lista.includes(id)) gravarLista(KEY_PARTILHADAS, [...lista, id]);
}

export function esquecerPartilhada(id) {
	gravarLista(KEY_PARTILHADAS, partilhadasLembradas().filter(x => x !== id));
}

// =============================================================================
// Ler folhas
// =============================================================================

/** Folhas privadas deste dispositivo */
export function listarPrivadas() {
	migrarFormatoAntigo();
	return carregarPrivadas();
}

/**
 * As folhas da página inicial: partilhadas, públicas e privadas.
 * Admin vê todas as remotas; os outros veem as públicas e as partilhadas que já abriram.
 */
export async function listarParaInicio() {
	const privadas = listarPrivadas();
	if (dbApi.isAdminAuthenticated()) {
		const todas = await dbApi.listarTodasFolhas();
		return [...todas.filter(f => f.tipo === "partilhada"), ...todas.filter(f => f.tipo === "publica"), ...privadas];
	}
	const { folhas: partilhadas, inexistentes } = await dbApi.carregarFolhasPorId(partilhadasLembradas());
	inexistentes.forEach(esquecerPartilhada); // já não existem (foram apagadas)
	const publicas = await dbApi.listarFolhasPublicas();
	return [...partilhadas, ...publicas, ...privadas];
}

/** Uma folha pelo ID: primeiro neste dispositivo, depois na base de dados. null se não existir. */
export async function obter(id) {
	if (!id) return null;
	const privada = carregarPrivadas().find(f => f.id === id);
	if (privada) return privada;
	return dbApi.carregarFolha(id);
}

/** Ao abrir uma folha partilhada (sem ser admin), fica na lista da página inicial */
export function registarAbertura(folha) {
	if (folha?.tipo === "partilhada" && !dbApi.isAdminAuthenticated()) lembrarPartilhada(folha.id);
}

// =============================================================================
// Criar, gravar e apagar
// =============================================================================

/** Cria uma folha privada com os momentos base. Devolve a folha, ou null se não houver espaço. */
export function criarPrivada(titulo, data, notas) {
	const folhas = lerLista(KEY_PRIVADAS);
	const novaFolha = {
		id: gerarId(),
		tipo: "privada",
		titulo: titulo || "Nova folha",
		data: data || "",
		notas: notas || "",
		momentos: MOMENTOS_BASE.map(m => ({ id: m.id, label: m.label, canticos: [] }))
	};
	folhas.push(novaFolha);
	if (!guardarPrivadas(folhas)) return null;
	pedirArmazenamentoPersistente();
	return novaFolha;
}

function guardarPrivada(folha) {
	const folhas = lerLista(KEY_PRIVADAS);
	const indice = folhas.findIndex(f => f.id === folha.id);
	if (indice === -1) return false;
	folhas[indice] = { ...folha, tipo: "privada" };
	return guardarPrivadas(folhas);
}

async function guardarRemota(folha) {
	let resultado;
	try {
		resultado = await dbApi.atualizarFolha(folha);
	} catch (e) {
		console.error("Erro a atualizar folha remota:", e);
		resultado = { sucesso: false, erro: e.message };
	}

	if (resultado?.conflito) {
		await avisar(resultado.erro + "\n\nA página vai ser recarregada para mostrar a versão atual. " +
			"A sua última alteração não foi gravada; volte a fazê-la, se ainda for precisa.");
		location.reload();
		return false;
	}
	if (!resultado?.sucesso) {
		avisar("Não foi possível guardar as alterações: " + (resultado?.erro || "erro desconhecido"));
		return false;
	}
	return true;
}

// Gravações em fila: uma de cada vez, por ordem. Se já houver uma à espera, junta-se a ela
// (grava o estado mais recente da folha). Evita gravações sobrepostas e falsos conflitos.
let _ultimaGravacao = Promise.resolve(true);
let _gravacaoPendente = null;
let _folhaPendente = null;

/**
 * Grava a folha onde ela estiver (dispositivo ou base de dados). Devolve Promise<boolean>.
 * Numa folha remota, se ela foi alterada noutro dispositivo, avisa e recarrega a página.
 */
export function guardar(folha) {
	_folhaPendente = folha;
	if (_gravacaoPendente) return _gravacaoPendente;
	const pendente = _ultimaGravacao.then(() => {
		const aGravar = _folhaPendente;
		_gravacaoPendente = null;
		_folhaPendente = null;
		if (!aGravar) return false;
		return aGravar.tipo === "privada" ? guardarPrivada(aGravar) : guardarRemota(aGravar);
	});
	_gravacaoPendente = pendente;
	_ultimaGravacao = pendente.catch(() => false);
	return pendente;
}

/**
 * Apaga uma folha. Privada: vai para a reciclagem deste dispositivo (30 dias).
 * Remota: vai para a reciclagem da base de dados (só o admin a recupera).
 * Devolve { sucesso, erro? }.
 */
export async function apagar(folha) {
	if (folha.tipo === "privada") {
		return apagarParaReciclagem(folha.id) ? { sucesso: true } : { sucesso: false, erro: "Não foi possível apagar neste dispositivo." };
	}
	const resultado = await dbApi.apagarFolha(folha);
	if (resultado.sucesso) esquecerPartilhada(folha.id);
	return resultado;
}

/** Texto do aviso antes de apagar (diz onde a folha fica guardada) */
export function avisoApagar(folha) {
	return folha.tipo === "privada"
		? `Tem a certeza que quer apagar esta folha? Fica na reciclagem deste dispositivo durante ${DIAS_RECICLAGEM} dias (Definições → Folhas privadas).`
		: "Tem a certeza que quer apagar esta folha? Fica guardada na reciclagem (só o administrador a pode recuperar).";
}

/**
 * Pede o código de edição se for preciso (folhas remotas). Privadas: sempre autorizado.
 * Devolve { sucesso, erro? }.
 */
export async function autorizarEdicao(folha) {
	if (folha.tipo === "privada") return { sucesso: true };
	return dbApi.autenticarFolha(folha);
}

/** Esta folha pode ter código de edição (é remota)? */
export function temCodigo(folha) {
	return folha?.tipo !== "privada";
}

/**
 * Muda o tipo de uma folha. Nunca apaga a origem antes de o destino estar gravado.
 * Devolve { sucesso, folha?, erro? } — `folha` é a folha no novo tipo.
 */
export async function mudarTipo(folha, tipoDestino) {
	const tipoOrigem = folha.tipo;
	const tiposValidos = ["privada", "partilhada", "publica"];
	if (!tiposValidos.includes(tipoOrigem) || !tiposValidos.includes(tipoDestino)) {
		return { sucesso: false, erro: "Tipo de folha inválido" };
	}
	if (tipoOrigem === tipoDestino) return { sucesso: true, folha };

	try {
		// Privada → remota: cria na base de dados; só depois apaga a cópia local
		if (tipoOrigem === "privada") {
			if (tipoDestino === "publica" && !dbApi.isAdminAuthenticated()) {
				return { sucesso: false, erro: "Só o administrador pode tornar uma folha pública." };
			}
			const codigo = await dbApi.pedirNovoCodigo();
			if (!codigo) return { sucesso: false, erro: "Operação cancelada." };

			const remota = await dbApi.criarFolhaRemota(tipoDestino, folha, codigo);
			guardarPrivadas(lerLista(KEY_PRIVADAS).filter(f => f.id !== folha.id));
			if (tipoDestino === "partilhada") lembrarPartilhada(remota.id);
			await avisar(`Folha ${tipoDestino === "publica" ? "pública" : "partilhada"} criada.\nCódigo de edição: ${codigo}\n(Fica também visível no painel de partilha.)`);
			return { sucesso: true, folha: remota };
		}

		// Partilhada ↔ pública (admin)
		if (tipoDestino !== "privada") {
			const resultado = await dbApi.mudarTipoRemoto(folha, tipoDestino);
			if (resultado.sucesso && tipoDestino === "partilhada") lembrarPartilhada(folha.id);
			return resultado;
		}

		// Remota → privada: copia localmente; só depois apaga a remota (vai para bin-folhas)
		const local = { ...folha, tipo: "privada" };
		delete local.codigoSalt;
		delete local.codigoHash;
		delete local.dataModificacao;
		guardarPrivadas([...lerLista(KEY_PRIVADAS).filter(f => f.id !== folha.id), local]);

		const apagada = await apagar(folha);
		if (!apagada.sucesso) {
			return {
				sucesso: false,
				erro: `A cópia privada foi criada, mas a folha remota não foi apagada: ${apagada.erro}`
			};
		}
		return { sucesso: true, folha: carregarPrivadas().find(f => f.id === folha.id) };
	} catch (erro) {
		console.error(`Erro ao mover folha de ${tipoOrigem} para ${tipoDestino}:`, erro);
		return { sucesso: false, erro: erro.message || "Erro desconhecido" };
	}
}

/** Cria uma cópia privada (neste dispositivo) de uma folha. Devolve a cópia, ou null. */
export function copiarParaPrivada(folha) {
	const copia = criarPrivada(folha.titulo, folha.data, folha.notas);
	if (!copia) return null; // sem espaço: o aviso já foi mostrado
	copia.momentos = JSON.parse(JSON.stringify(folha.momentos || []));
	// A cópia fica com a mesma predefinição do que se vê
	if (Array.isArray(folha.ocultar)) copia.ocultar = [...folha.ocultar];
	return guardarPrivada(copia) ? copia : null;
}

/** Endereço para partilhar uma folha */
export function linkPartilha(folhaId) {
	const base = new URL(window.location.href);
	const basePath = `${base.origin}${base.pathname}`.replace(/\/$/, "");
	return `${basePath}/#/folha?id=${encodeURIComponent(String(folhaId))}`;
}

// =============================================================================
// Preferências deste dispositivo por folha (transposições, "Ver por página", "Mostrar")
// =============================================================================

export function lerPreferencias(folhaId) {
	try {
		const dados = localStorage.getItem(PREFIXO_PREFS + folhaId);
		return dados ? JSON.parse(dados) : {};
	} catch (e) {
		console.warn("Erro ao carregar preferências locais:", e);
		return {};
	}
}

export function gravarPreferencias(folhaId, prefs) {
	try {
		localStorage.setItem(PREFIXO_PREFS + folhaId, JSON.stringify(prefs));
	} catch (e) {
		console.warn("Erro ao guardar preferências locais:", e);
	}
}

// =============================================================================
// Reciclagem local (folhas privadas apagadas, durante 30 dias)
// =============================================================================

function lerReciclagem() {
	const limite = Date.now() - DIAS_RECICLAGEM * 24 * 3600 * 1000;
	const lista = lerLista(KEY_RECICLAGEM);
	const validas = lista.filter(item => item?.folha?.id && new Date(item.apagadaEm).getTime() > limite);
	if (validas.length !== lista.length) gravarLista(KEY_RECICLAGEM, validas);
	return validas;
}

function apagarParaReciclagem(id) {
	const folha = lerLista(KEY_PRIVADAS).find(f => f.id === id);
	if (!folha) return false;
	const reciclagem = lerReciclagem().filter(item => item.folha.id !== id);
	reciclagem.push({ folha, apagadaEm: new Date().toISOString() });
	if (!gravarLista(KEY_RECICLAGEM, reciclagem)) return false;
	return guardarPrivadas(lerLista(KEY_PRIVADAS).filter(f => f.id !== id));
}

export function listarReciclagem() {
	return lerReciclagem()
		.sort((a, b) => b.apagadaEm.localeCompare(a.apagadaEm))
		.map(item => ({
			...item,
			expiraEm: new Date(new Date(item.apagadaEm).getTime() + DIAS_RECICLAGEM * 24 * 3600 * 1000).toISOString()
		}));
}

export function restaurarDaReciclagem(id) {
	const reciclagem = lerReciclagem();
	const item = reciclagem.find(x => x.folha.id === id);
	if (!item) return false;
	const folhas = lerLista(KEY_PRIVADAS);
	// Se já existir uma folha com o mesmo ID, a restaurada fica como cópia
	const folha = folhas.some(f => f.id === id)
		? { ...item.folha, id: gerarId(), titulo: `${item.folha.titulo} (restaurada)` }
		: item.folha;
	folhas.push({ ...folha, tipo: "privada" });
	if (!guardarPrivadas(folhas)) return false;
	return gravarLista(KEY_RECICLAGEM, reciclagem.filter(x => x.folha.id !== id));
}

export function apagarDaReciclagem(id) {
	return gravarLista(KEY_RECICLAGEM, lerReciclagem().filter(x => x.folha.id !== id));
}

// =============================================================================
// Exportar / importar folhas privadas (cópia num ficheiro)
// =============================================================================

export function exportarPrivadas() {
	return {
		formato: "cancioneiro-folhas-privadas",
		versao: 1,
		exportadoEm: new Date().toISOString(),
		folhas: carregarPrivadas()
	};
}

// Junta as folhas de um ficheiro exportado. Nunca apaga nem substitui folhas existentes:
// uma folha igual é ignorada; uma diferente com o mesmo ID entra como cópia.
// Devolve { sucesso, importadas, ignoradas, erro? }.
export function importarPrivadas(dados) {
	if (!dados || dados.formato !== "cancioneiro-folhas-privadas" || !Array.isArray(dados.folhas)) {
		return { sucesso: false, erro: "O ficheiro não é uma exportação de folhas privadas do Cancioneiro." };
	}
	const folhas = lerLista(KEY_PRIVADAS);
	let importadas = 0, ignoradas = 0;
	for (const f of dados.folhas) {
		if (!f || typeof f.id !== "string" || !Array.isArray(f.momentos)) { ignoradas++; continue; }
		const existente = folhas.find(x => x.id === f.id);
		if (existente && JSON.stringify({ ...existente, tipo: "privada" }) === JSON.stringify({ ...f, tipo: "privada" })) {
			ignoradas++;
			continue;
		}
		const nova = existente
			? { ...f, id: gerarId(), titulo: `${f.titulo || "Folha"} (importada)` }
			: f;
		folhas.push({ ...nova, tipo: "privada" });
		importadas++;
	}
	if (importadas && !guardarPrivadas(folhas)) return { sucesso: false, erro: "Sem espaço para guardar." };
	return { sucesso: true, importadas, ignoradas };
}

// =============================================================================
// Códigos de edição (folhas remotas): passam para a base de dados
// =============================================================================

export const codigos = {
	guardado: (folha) => temCodigo(folha) ? dbApi.obterCodigoGuardado(folha.id) : null,
	esquecer: (folha) => dbApi.esquecerCodigo(folha.id),
	pedirNovo: (mensagem) => dbApi.pedirNovoCodigo(mensagem),
	alterar: (folha, novo) => dbApi.alterarCodigo(folha, novo)
};
