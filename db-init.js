// Import the functions you need from the SDKs you need
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-app.js";
import {
	getFirestore, collection, getDocs, doc, getDoc, updateDoc,
	setDoc, runTransaction, serverTimestamp, writeBatch, query, where,
	deleteField, FieldPath
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-firestore.js";
import {
	getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut,
	setPersistence, browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
	apiKey: "AIzaSyASNaUeakhEr2mAB2cLZ1ufGkHrm0lHbYM",
	authDomain: "cancioneirogjb.firebaseapp.com",
	projectId: "cancioneirogjb",
	storageBucket: "cancioneirogjb.firebasestorage.app",
	messagingSenderId: "569511586127",
	appId: "1:569511586127:web:c9cff6ec41b17851f13d3a",
	measurementId: "G-1WRP9RXLEM"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// A sessão do admin acaba ao fechar o separador
const persistenciaPronta = setPersistence(auth, browserSessionPersistence);

// Expor a base de dados para ser usada pelo app.js, cantico.js, folhas.js, etc.
window.Cancioneiro = window.Cancioneiro || {};
window.Cancioneiro.db = db;
window.Cancioneiro.auth = auth;

// --- CONSTANTES ---
const UID_ADMIN = "L74iAbt0r8gePYFJJ67SGpRigyI3";
const EMAIL_ADMIN = "admin@cancioneirogjb.com";
const DURACAO_ADMIN_MS = 8 * 60 * 60 * 1000; // 8 horas (as regras do Firestore têm o mesmo limite)

const COL_FOLHAS = "folhas";
const COL_SEGREDOS = "folhas-segredos";
const COL_PROVAS = "folhas-provas";
const COL_BIN_FOLHAS = "bin-folhas";

// Pacote: um só documento com todos os cânticos (1 leitura por visita em vez de ~125 por página).
// A coleção "canticos" continua a ser a fonte principal; o pacote é uma cópia, atualizada
// no mesmo lote sempre que o admin grava ou apaga um cântico.
const COL_CANTICOS = "canticos";
const DOC_PACOTE = ["pacotes", "canticos"];
const KEY_PACOTE_LOCAL = "pacote_canticos";       // cópia local (localStorage)
const KEY_PACOTE_VERIFICADO = "pacote_verificado"; // sessão de admin em que já se verificou
const ESPERA_PACOTE_MS = 1500; // se a rede demorar mais do que isto, usa-se a cópia local

// Únicos campos aceites pelas regras num documento de folha
const CAMPOS_FOLHA = ["id", "tipo", "titulo", "data", "notas", "momentos",
	"codigoSalt", "dataCriacao", "dataModificacao", "ocultar"];

// Opções do menu "Mostrar" que uma folha pode esconder por omissão (as regras aceitam só estas)
const OPCOES_OCULTAR_FOLHA = ["cabecalho", "momento", "titulo", "autor", "tom", "categorias",
	"notas", "seccoes", "comentarios", "abrir"];

const CODIGO_MINIMO = 6;
const KEY_CODIGOS = "codigos_folhas";
const KEY_PARTILHADAS = "folhas_partilhadas";

// --- HASHING E CÓDIGOS ---
const AuthUtils = {
	sha256hex: async function (texto) {
		const dados = new TextEncoder().encode(texto);
		const hash = await crypto.subtle.digest("SHA-256", dados);
		return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
	},

	/** chave = sha256(codigo + salt): é o que viaja no pedido; o código nunca sai do dispositivo */
	chaveDe: function (codigo, salt) {
		return this.sha256hex(codigo + salt);
	},

	/** verificador = sha256(chave): fica em folhas-segredos, ilegível */
	verificadorDe: function (chave) {
		return this.sha256hex(chave);
	},

	aleatorioHex: function (bytes) {
		return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
			.map(b => b.toString(16).padStart(2, "0")).join("");
	},

	gerarSalt: function () { return this.aleatorioHex(8); },
	gerarNonce: function () { return this.aleatorioHex(16); },

	/** Código aleatório de 8 caracteres, sem caracteres ambíguos (0/O, 1/l/I) */
	gerarCodigo: function () {
		const alfabeto = "abcdefghjkmnpqrstuvwxyz23456789";
		return Array.from(crypto.getRandomValues(new Uint8Array(8)))
			.map(b => alfabeto[b % alfabeto.length]).join("");
	}
};

// --- CÓDIGOS GUARDADOS NO DISPOSITIVO (localStorage) ---
function lerCodigos() {
	try { return JSON.parse(localStorage.getItem(KEY_CODIGOS) || "{}"); } catch { return {}; }
}
function obterCodigoGuardado(id) {
	return lerCodigos()[id]?.codigo || null;
}
function guardarCodigo(id, codigo) {
	const codigos = lerCodigos();
	codigos[id] = { codigo };
	localStorage.setItem(KEY_CODIGOS, JSON.stringify(codigos));
}
function esquecerCodigo(id) {
	const codigos = lerCodigos();
	delete codigos[id];
	localStorage.setItem(KEY_CODIGOS, JSON.stringify(codigos));
}

// --- LISTA LOCAL DE FOLHAS PARTILHADAS ---
function removerDaListaPartilhadas(id) {
	try {
		const lista = JSON.parse(localStorage.getItem(KEY_PARTILHADAS) || "[]");
		localStorage.setItem(KEY_PARTILHADAS, JSON.stringify(lista.filter(x => x !== id)));
	} catch { /* ignora */ }
}

// --- FOLHA "LIMPA" (só os campos aceites pelas regras) ---
function limparFolha(folha, tipo, salt) {
	const limpa = {
		id: String(folha.id),
		tipo: tipo,
		titulo: String(folha.titulo || "Nova folha"),
		data: String(folha.data || ""),
		notas: String(folha.notas || ""),
		// JSON elimina valores undefined, que o Firestore recusa
		momentos: JSON.parse(JSON.stringify(folha.momentos || [])),
		codigoSalt: String(salt),
		dataCriacao: String(folha.dataCriacao || new Date().toISOString()),
		dataModificacao: new Date().toISOString()
	};
	// Predefinição do que se vê (menu "Mostrar"); sem ela, a app usa a predefinição geral
	if (Array.isArray(folha.ocultar)) {
		limpa.ocultar = [...new Set(folha.ocultar.filter(o => OPCOES_OCULTAR_FOLHA.includes(o)))];
	}
	return limpa;
}

// Erro lançado quando a folha foi alterada noutro dispositivo desde que foi aberta
class ErroConflito extends Error {
	constructor(mensagem) { super(mensagem); this.name = "ErroConflito"; }
}

function ehPermissaoNegada(erro) {
	return erro && (erro.code === "permission-denied" || /PERMISSION_DENIED/i.test(erro.message || ""));
}

/**
 * Pede um código novo ao utilizador (sugere um gerado). Devolve null se cancelar.
 */
function pedirNovoCodigo(mensagem = "Defina um código de edição para a folha") {
	let sugestao = AuthUtils.gerarCodigo();
	while (true) {
		const codigo = prompt(`${mensagem} (mínimo ${CODIGO_MINIMO} caracteres).\nPode usar o código sugerido:`, sugestao);
		if (codigo === null) return null;
		const limpo = codigo.trim();
		if (limpo.length >= CODIGO_MINIMO) return limpo;
		alert(`O código tem de ter pelo menos ${CODIGO_MINIMO} caracteres.`);
		sugestao = limpo || AuthUtils.gerarCodigo();
	}
}

// --- ESTADO DO ADMIN ---
let adminLoginEm = null;   // ms do último login (auth_time do token)
let temporizadorAdmin = null;

function agendarFimSessaoAdmin() {
	clearTimeout(temporizadorAdmin);
	if (!adminLoginEm) return;
	const restante = adminLoginEm + DURACAO_ADMIN_MS - Date.now();
	if (restante <= 0) {
		signOut(auth);
		return;
	}
	temporizadorAdmin = setTimeout(async () => {
		await signOut(auth);
		alert("A sessão de administrador terminou (8 horas). Volte a iniciar sessão se precisar.");
	}, restante);
}

onAuthStateChanged(auth, async (user) => {
	const eraAdmin = window.Cancioneiro.dbApi?.isAdminAuthenticated();

	if (user && user.uid === UID_ADMIN) {
		try {
			const token = await user.getIdTokenResult();
			adminLoginEm = Date.parse(token.authTime);
		} catch {
			adminLoginEm = null;
		}
	} else {
		adminLoginEm = null;
	}
	agendarFimSessaoAdmin();

	const ehAdmin = window.Cancioneiro.dbApi.isAdminAuthenticated();
	if (ehAdmin !== eraAdmin) {
		document.dispatchEvent(new CustomEvent("admin-alterado", { detail: { autenticado: ehAdmin } }));
	}
	if (ehAdmin) verificarPacoteNaSessaoDeAdmin();
});

// --- PACOTE DE CÂNTICOS ---
// O pacote tem a forma { versao: "<ISO>", canticos: { <id>: <dados do documento> } }.

let _pacote = null; // Promise<{ versao, canticos } | null> desta sessão (null = não há pacote)

function lerPacoteLocal() {
	try {
		const p = JSON.parse(localStorage.getItem(KEY_PACOTE_LOCAL) || "null");
		return p && typeof p.canticos === "object" ? p : null;
	} catch {
		return null;
	}
}

function guardarPacoteLocal(pacote) {
	try {
		localStorage.setItem(KEY_PACOTE_LOCAL, JSON.stringify(pacote));
	} catch {
		// Sem espaço: a cópia local é só uma ajuda, a app funciona sem ela
	}
}

async function lerPacoteDoServidor() {
	const snap = await getDoc(doc(db, ...DOC_PACOTE));
	if (!snap.exists()) return null;
	const pacote = snap.data();
	if (!pacote || typeof pacote.canticos !== "object") return null;
	guardarPacoteLocal(pacote);
	return pacote;
}

/**
 * O pacote desta sessão. Lê-se uma vez; se a rede demorar, usa-se logo a cópia local e a
 * versão do servidor fica para as páginas seguintes. Devolve null se não houver pacote
 * (antes da primeira verificação do admin): aí lê-se a coleção, como antes.
 */
function obterPacote() {
	if (_pacote) return _pacote;

	const doServidor = lerPacoteDoServidor();
	const local = lerPacoteLocal();

	if (!local) {
		_pacote = doServidor.catch(erro => {
			console.warn("Não foi possível ler o pacote de cânticos:", erro);
			return null;
		});
		return _pacote;
	}

	// Há cópia local: espera pouco pelo servidor; quando ele responder, passa a valer a versão nova
	const comEspera = new Promise(resolve => {
		const temporizador = setTimeout(() => resolve(local), ESPERA_PACOTE_MS);
		doServidor.then(pacote => {
			clearTimeout(temporizador);
			if (pacote) _pacote = Promise.resolve(pacote);
			resolve(pacote || local);
		}, () => {
			clearTimeout(temporizador);
			resolve(local);
		});
	});
	_pacote = comEspera;
	return _pacote;
}

// Depois de uma gravação do admin: põe a alteração na cópia local e na memória da sessão,
// para as páginas seguintes não mostrarem a versão anterior.
function atualizarCopiasDoPacote(id, dados) {
	const aplicar = pacote => {
		if (!pacote) return;
		if (dados === null) delete pacote.canticos[id];
		else pacote.canticos[id] = JSON.parse(JSON.stringify(dados));
	};
	const local = lerPacoteLocal();
	if (local) {
		aplicar(local);
		guardarPacoteLocal(local);
	}
	if (_pacote) _pacote = _pacote.then(pacote => { aplicar(pacote); return pacote; });
}

// Linha do índice (a lista de cânticos) a partir dos dados de um cântico
function entradaIndice(id, data) {
	return {
		id,
		titulo: data.titulo,
		subtitulo: data.subtitulo,
		autor: data.autor,
		tom: data.tom,
		categorias: data.categorias || []
	};
}

// Mesma ordem que a coleção devolve (por ID), para a navegação ‹ › não mudar
function porId(a, b) {
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function lerColecaoCanticos() {
	const snap = await getDocs(collection(db, COL_CANTICOS));
	const canticos = {};
	snap.forEach(d => { canticos[d.id] = d.data(); });
	return canticos;
}

// JSON com as chaves ordenadas, para comparar o pacote com a coleção
function jsonEstavel(valor) {
	if (Array.isArray(valor)) return `[${valor.map(jsonEstavel).join(",")}]`;
	if (valor && typeof valor === "object") {
		return `{${Object.keys(valor).sort().map(k => `${JSON.stringify(k)}:${jsonEstavel(valor[k])}`).join(",")}}`;
	}
	return JSON.stringify(valor ?? null);
}

/**
 * Só admin. Compara o pacote com a coleção e reconstrói-o se faltar ou estiver diferente.
 * forcar = true reconstrói sempre (botão "Reconstruir pacote").
 * Devolve { sucesso, reconstruido, total, erro? }.
 */
async function verificarPacote(forcar = false) {
	try {
		const canticos = await lerColecaoCanticos();
		const snap = await getDoc(doc(db, ...DOC_PACOTE));
		const atual = snap.exists() ? snap.data() : null;
		const igual = !forcar && atual && jsonEstavel(atual.canticos || {}) === jsonEstavel(canticos);
		const total = Object.keys(canticos).length;
		if (igual) return { sucesso: true, reconstruido: false, total };

		const pacote = { versao: new Date().toISOString(), canticos };
		await setDoc(doc(db, ...DOC_PACOTE), pacote);
		guardarPacoteLocal(pacote);
		_pacote = Promise.resolve(pacote);
		return { sucesso: true, reconstruido: true, total, criado: !atual };
	} catch (erro) {
		console.error("Erro ao verificar o pacote de cânticos:", erro);
		return { sucesso: false, erro: erro.message || "erro desconhecido" };
	}
}

// Uma vez por sessão de admin: se o pacote faltar ou estiver diferente da coleção, corrige-o
async function verificarPacoteNaSessaoDeAdmin() {
	const marca = String(adminLoginEm);
	if (sessionStorage.getItem(KEY_PACOTE_VERIFICADO) === marca) return;
	const resultado = await verificarPacote();
	if (!resultado.sucesso) return;
	sessionStorage.setItem(KEY_PACOTE_VERIFICADO, marca);
	if (resultado.reconstruido) {
		console.info(`[pacote] ${resultado.criado ? "Criado" : "Atualizado"} com ${resultado.total} cânticos.`);
		alert(`Pacote de cânticos ${resultado.criado ? "criado" : "atualizado"} (${resultado.total} cânticos).`);
	}
}

// Dentro de uma transação: atualiza (ou retira, com dados = null) um cântico no pacote,
// se o pacote existir. Se ainda não existir, a verificação do admin cria-o.
function pacoteNaTransacao(transacao, pacoteSnap, id, dados) {
	if (!pacoteSnap.exists()) return;
	transacao.update(pacoteSnap.ref,
		new FieldPath("canticos", id), dados === null ? deleteField() : dados,
		"versao", new Date().toISOString());
}

// --- FUNÇÕES GLOBAIS DE BASE DE DADOS ---

window.Cancioneiro.dbApi = {

	CODIGO_MINIMO,
	gerarCodigo: () => AuthUtils.gerarCodigo(),
	pedirNovoCodigo,
	obterCodigoGuardado,
	esquecerCodigo,

	// ===== Funções para cânticos =====

	/**
	 * Lista de cânticos (só metadados). Vem do pacote (1 leitura por visita); se ainda não
	 * houver pacote, lê a coleção, como antes.
	 */
	carregarIndice: async function () {
		const pacote = await obterPacote();
		if (pacote) {
			return Object.entries(pacote.canticos)
				.map(([id, data]) => entradaIndice(id, data))
				.sort(porId);
		}
		const canticos = await lerColecaoCanticos();
		return Object.entries(canticos).map(([id, data]) => entradaIndice(id, data)).sort(porId);
	},

	/**
	 * Dados completos de um cântico. Vem do pacote; opcoes.daColecao = true lê sempre o
	 * documento da coleção (o editor de cânticos usa-o, para editar a versão gravada).
	 */
	carregarCantico: async function (id, opcoes = {}) {
		if (!id) return null;
		if (!opcoes.daColecao) {
			const pacote = await obterPacote();
			const data = pacote?.canticos[id];
			if (data) return JSON.parse(JSON.stringify(data)); // cópia: quem a recebe pode alterá-la
		}
		const docSnap = await getDoc(doc(db, COL_CANTICOS, id));
		return docSnap.exists() ? docSnap.data() : null;
	},

	// Só admin. Cria o cântico na coleção e no pacote, na mesma transação.
	criarCantico: async function (canticoData) {
		// FALTA gerar ID unico com base no titulo, subtitulo e outros canticos existentes para evitar duplicados
		const docRef = doc(collection(db, COL_CANTICOS));
		const pacoteRef = doc(db, ...DOC_PACOTE);
		await runTransaction(db, async (transacao) => {
			const pacoteSnap = await transacao.get(pacoteRef);
			transacao.set(docRef, canticoData);
			pacoteNaTransacao(transacao, pacoteSnap, docRef.id, canticoData);
		});
		atualizarCopiasDoPacote(docRef.id, canticoData);
		return docRef.id;
	},

	// Só admin. Move o cântico para a reciclagem e retira-o do pacote, na mesma transação.
	apagarCantico: async function (id) {
		try {
			const docRef = doc(db, COL_CANTICOS, id);
			const binRef = doc(db, "bin-canticos", id); // Mantém o MESMO ID na reciclagem
			const pacoteRef = doc(db, ...DOC_PACOTE);

			await runTransaction(db, async (transaction) => {
				const docSnap = await transaction.get(docRef);
				const pacoteSnap = await transaction.get(pacoteRef);

				if (!docSnap.exists()) {
					throw new Error("O cântico não existe.");
				}

				const canticoData = docSnap.data();

				// 1. Move para a reciclagem preservando o ID e adicionando a data de eliminação
				transaction.set(binRef, {
					...canticoData,
					deletedAt: serverTimestamp()
				});

				// 2. Elimina da coleção original e do pacote na mesma operação atómica
				transaction.delete(docRef);
				pacoteNaTransacao(transaction, pacoteSnap, id, null);
			});

			atualizarCopiasDoPacote(id, null);
			return {sucesso: true};
		} catch (error) {
			console.error("Erro ao mover cântico para a reciclagem:", error);
			return {sucesso: false, mensagem: error.message};
		}
	},

	// Só admin. Atualiza o cântico na coleção e no pacote, na mesma transação.
	atualizarCantico: async function (id, canticoData) {
		const docRef = doc(db, COL_CANTICOS, id);
		const pacoteRef = doc(db, ...DOC_PACOTE);
		let completo = null;
		await runTransaction(db, async (transacao) => {
			const docSnap = await transacao.get(docRef);
			const pacoteSnap = await transacao.get(pacoteRef);
			if (!docSnap.exists()) throw new Error("O cântico não existe.");
			completo = { ...docSnap.data(), ...canticoData };
			transacao.update(docRef, canticoData);
			pacoteNaTransacao(transacao, pacoteSnap, id, completo);
		});
		atualizarCopiasDoPacote(id, completo);
		return true;
	},

	// Só admin. Compara o pacote com a coleção e corrige-o (forcar = true reconstrói sempre).
	verificarPacote: (forcar = false) => verificarPacote(forcar),

	// ===== Funções para folhas (partilhadas e públicas, coleção única "folhas") =====

	/**
	 * Carrega uma folha remota pelo ID. Devolve null se não existir.
	 */
	carregarFolha: async function (id) {
		if (!id) return null;
		const docSnap = await getDoc(doc(db, COL_FOLHAS, id));
		return docSnap.exists() ? docSnap.data() : null;
	},

	/** Folhas públicas (a regra exige o filtro por tipo) */
	listarFolhasPublicas: async function () {
		const snap = await getDocs(query(collection(db, COL_FOLHAS), where("tipo", "==", "publica")));
		return snap.docs.map(d => d.data());
	},

	/** Todas as folhas remotas (só o admin) */
	listarTodasFolhas: async function () {
		const snap = await getDocs(collection(db, COL_FOLHAS));
		return snap.docs.map(d => d.data());
	},

	/**
	 * Carrega as folhas partilhadas cujos IDs estão guardados neste dispositivo.
	 * Remove da lista local as que já não existem.
	 */
	listarFolhaPartilhada: async function (listaId) {
		if (!Array.isArray(listaId) || listaId.length === 0) return [];

		const folhas = [];
		for (const id of listaId) {
			try {
				const folha = await this.carregarFolha(id);
				if (folha) folhas.push(folha);
				else removerDaListaPartilhadas(id);
			} catch (erro) {
				console.error(`Erro ao carregar a folha ${id}:`, erro);
			}
		}
		return folhas;
	},

	/**
	 * Cria uma folha remota com um código de edição.
	 * Grava a folha e o segredo no mesmo lote.
	 */
	criarFolhaRemota: async function (tipo, folha, codigo) {
		if (!["partilhada", "publica"].includes(tipo)) throw new Error(`Tipo de folha inválido: ${tipo}`);
		if (!codigo || codigo.trim().length < CODIGO_MINIMO) {
			throw new Error(`O código tem de ter pelo menos ${CODIGO_MINIMO} caracteres.`);
		}

		const salt = AuthUtils.gerarSalt();
		const chave = await AuthUtils.chaveDe(codigo.trim(), salt);
		const verificador = await AuthUtils.verificadorDe(chave);
		const dados = limparFolha({ ...folha, dataCriacao: null }, tipo, salt);

		const lote = writeBatch(db);
		lote.set(doc(db, COL_FOLHAS, dados.id), dados);
		lote.set(doc(db, COL_SEGREDOS, dados.id), { verificador });
		await lote.commit();

		guardarCodigo(dados.id, codigo.trim());
		return dados;
	},

	/**
	 * Confirma um código escrevendo só a prova. Devolve true/false.
	 */
	validarCodigo: async function (folha, codigo) {
		const chave = await AuthUtils.chaveDe(codigo, folha.codigoSalt);
		try {
			await setDoc(doc(db, COL_PROVAS, folha.id), { chave, nonce: AuthUtils.gerarNonce() });
			return true;
		} catch (erro) {
			if (ehPermissaoNegada(erro)) return false;
			throw erro;
		}
	},

	/**
	 * Garante que o utilizador pode editar a folha (admin, código guardado válido, ou código pedido).
	 * Devolve { sucesso, admin_bypass?, codigo?, erro? }.
	 */
	autenticarFolha: async function (folha) {
		if (this.isAdminAuthenticated()) return { sucesso: true, admin_bypass: true };

		let codigo = obterCodigoGuardado(folha.id);
		for (let tentativa = 0; tentativa < 3; tentativa++) {
			if (!codigo) {
				const introduzido = prompt("Insira o código de edição desta folha:");
				if (!introduzido || !introduzido.trim()) return { sucesso: false, erro: "Código não fornecido" };
				codigo = introduzido.trim();
			}
			try {
				if (await this.validarCodigo(folha, codigo)) {
					guardarCodigo(folha.id, codigo);
					return { sucesso: true, codigo };
				}
			} catch (erro) {
				console.error("Erro ao validar o código:", erro);
				return { sucesso: false, erro: "Erro ao validar o código. Tente novamente." };
			}
			esquecerCodigo(folha.id);
			codigo = null;
			alert("Código incorreto.");
		}
		return { sucesso: false, erro: "Código incorreto" };
	},

	/**
	 * Executa operações sobre uma folha remota, com a prova do código no mesmo lote.
	 * `operacoes(lote, dadosAtuais)` acrescenta as escritas ao lote.
	 * `verificar(tx)` (opcional): lê o estado atual numa transação antes de escrever;
	 *   pode lançar ErroConflito. O que devolver é passado a `operacoes` como `dadosAtuais`.
	 * Devolve { sucesso, erro? }.
	 */
	_escreverComCodigo: async function (folha, operacoes, verificar = null) {
		// Escreve num lote simples ou, se houver verificação, numa transação
		const executar = async (extra) => {
			if (verificar) {
				await runTransaction(db, async (tx) => {
					const dadosAtuais = await verificar(tx);
					operacoes(tx, dadosAtuais);
					if (extra) extra(tx);
				});
			} else {
				const lote = writeBatch(db);
				operacoes(lote);
				if (extra) extra(lote);
				await lote.commit();
			}
		};

		if (this.isAdminAuthenticated()) {
			await executar(null);
			return { sucesso: true };
		}

		const tentarLote = async (codigo) => {
			const chave = await AuthUtils.chaveDe(codigo, folha.codigoSalt);
			await executar((lote) => {
				lote.set(doc(db, COL_PROVAS, folha.id), { chave, nonce: AuthUtils.gerarNonce() });
			});
		};

		// 1) Com o código guardado (caso normal: uma só escrita em lote)
		const guardado = obterCodigoGuardado(folha.id);
		if (guardado) {
			try {
				await tentarLote(guardado);
				return { sucesso: true };
			} catch (erro) {
				if (!ehPermissaoNegada(erro)) throw erro;
				// Recusado: o código guardado ainda é válido? Se sim, o problema é outro.
				if (await this.validarCodigo(folha, guardado)) {
					console.error("Escrita recusada pelas regras (código válido):", erro);
					return { sucesso: false, erro: "A alteração foi recusada pelo servidor." };
				}
				esquecerCodigo(folha.id);
			}
		}

		// 2) Sem código válido: pede-o (e confirma-o) e tenta de novo
		const resultadoAuth = await this.autenticarFolha(folha);
		if (!resultadoAuth.sucesso) return resultadoAuth;
		if (resultadoAuth.admin_bypass) return this._escreverComCodigo(folha, operacoes, verificar);

		try {
			await tentarLote(resultadoAuth.codigo);
			return { sucesso: true };
		} catch (erro) {
			if (!ehPermissaoNegada(erro)) throw erro;
			console.error("Escrita recusada pelas regras (código válido):", erro);
			return { sucesso: false, erro: "A alteração foi recusada pelo servidor." };
		}
	},

	/**
	 * Grava uma folha remota. Recusa se a folha foi alterada noutro dispositivo
	 * desde que foi aberta (compara a dataModificacao numa transação).
	 * Em caso de sucesso, atualiza folhaData.dataModificacao (a versão aberta passa a ser a gravada).
	 * Devolve { sucesso, conflito?, erro? }.
	 */
	atualizarFolha: async function (folhaData) {
		if (!folhaData?.id || !["partilhada", "publica"].includes(folhaData.tipo)) {
			return { sucesso: false, erro: "Folha inválida" };
		}
		try {
			const versaoAberta = folhaData.dataModificacao || null;
			const dados = limparFolha(folhaData, folhaData.tipo, folhaData.codigoSalt);
			const ref = doc(db, COL_FOLHAS, dados.id);
			const resultado = await this._escreverComCodigo(
				folhaData,
				(lote) => { lote.set(ref, dados); },
				async (tx) => {
					const snap = await tx.get(ref);
					if (!snap.exists()) throw new ErroConflito("Esta folha já não existe (pode ter sido apagada noutro dispositivo).");
					const versaoRemota = snap.data().dataModificacao || null;
					if (versaoAberta && versaoRemota !== versaoAberta) {
						throw new ErroConflito("Esta folha foi alterada noutro dispositivo depois de a abrir.");
					}
				}
			);
			if (resultado.sucesso) folhaData.dataModificacao = dados.dataModificacao;
			return resultado;
		} catch (error) {
			if (error instanceof ErroConflito) return { sucesso: false, conflito: true, erro: error.message };
			console.error("Erro ao atualizar folha:", error);
			return { sucesso: false, erro: "Erro ao guardar a folha." };
		}
	},

	/**
	 * Apaga uma folha remota: vai para bin-folhas no mesmo lote.
	 */
	apagarFolha: async function (folha) {
		if (!folha?.id || !["partilhada", "publica"].includes(folha.tipo)) {
			return { sucesso: false, erro: "Folha inválida" };
		}
		try {
			const ref = doc(db, COL_FOLHAS, folha.id);
			// Na reciclagem fica a versão que está na base de dados (pode ser mais recente do que a aberta)
			const resultado = await this._escreverComCodigo(
				folha,
				(lote, atual) => {
					lote.set(doc(db, COL_BIN_FOLHAS, folha.id), { ...atual, apagadaEm: new Date().toISOString() });
					lote.delete(ref);
				},
				async (tx) => {
					const snap = await tx.get(ref);
					if (!snap.exists()) throw new ErroConflito("Esta folha já não existe (pode ter sido apagada noutro dispositivo).");
					return snap.data();
				}
			);
			if (resultado.sucesso) {
				esquecerCodigo(folha.id);
				removerDaListaPartilhadas(folha.id);
			}
			return resultado;
		} catch (error) {
			if (error instanceof ErroConflito) return { sucesso: false, conflito: true, erro: error.message };
			console.error("Erro ao apagar folha:", error);
			return { sucesso: false, erro: "Erro ao apagar a folha." };
		}
	},

	/**
	 * Muda o código de edição. Autoriza com o código atual (ou admin).
	 * Devolve { sucesso, codigo?, novoSalt?, erro? }.
	 */
	alterarCodigo: async function (folha, novoCodigo) {
		if (!novoCodigo || novoCodigo.trim().length < CODIGO_MINIMO) {
			return { sucesso: false, erro: `O novo código tem de ter pelo menos ${CODIGO_MINIMO} caracteres.` };
		}
		const codigo = novoCodigo.trim();

		try {
			const novoSalt = AuthUtils.gerarSalt();
			const verificador = await AuthUtils.verificadorDe(await AuthUtils.chaveDe(codigo, novoSalt));

			const novaData = new Date().toISOString();
			const resultado = await this._escreverComCodigo(folha, (lote) => {
				lote.set(doc(db, COL_SEGREDOS, folha.id), { verificador });
				lote.update(doc(db, COL_FOLHAS, folha.id), {
					codigoSalt: novoSalt,
					dataModificacao: novaData
				});
			});
			if (!resultado.sucesso) return resultado;

			// A versão aberta passa a ter o salt e a data novos (evita um falso conflito na gravação seguinte)
			folha.codigoSalt = novoSalt;
			folha.dataModificacao = novaData;

			guardarCodigo(folha.id, codigo);
			return { sucesso: true, codigo, novoSalt };
		} catch (error) {
			console.error("Erro ao alterar código:", error);
			return { sucesso: false, erro: "Erro ao alterar o código. Tente novamente." };
		}
	},

	// ===== Mover folhas entre tipos =====

	/**
	 * Muda o tipo de uma folha. Nunca apaga a origem antes de o destino estar gravado.
	 * Devolve { sucesso, folha?, erro? } — `folha` é a folha no novo tipo.
	 */
	moverFolha: async function (folha, tipoDestino) {
		const tipoOrigem = folha.tipo;
		const tiposValidos = ["privada", "partilhada", "publica"];
		if (!tiposValidos.includes(tipoOrigem) || !tiposValidos.includes(tipoDestino)) {
			return { sucesso: false, erro: "Tipo de folha inválido" };
		}
		if (tipoOrigem === tipoDestino) return { sucesso: true, folha };

		const admin = this.isAdminAuthenticated();

		try {
			// Privada → remota: cria na base de dados; só depois apaga a cópia local
			if (tipoOrigem === "privada") {
				if (tipoDestino === "publica" && !admin) {
					return { sucesso: false, erro: "Só o administrador pode tornar uma folha pública." };
				}
				const codigo = pedirNovoCodigo();
				if (!codigo) return { sucesso: false, erro: "Operação cancelada." };

				const remota = await this.criarFolhaRemota(tipoDestino, folha, codigo);
				window.Cancioneiro.folhas.apagar(folha.id);
				alert(`Folha ${tipoDestino === "publica" ? "pública" : "partilhada"} criada.\nCódigo de edição: ${codigo}\n(Fica também visível no painel de partilha.)`);
				return { sucesso: true, folha: remota };
			}

			// Partilhada ↔ pública: só muda o campo tipo (admin)
			if (tipoDestino !== "privada") {
				if (!admin) return { sucesso: false, erro: "Só o administrador pode mudar entre partilhada e pública." };
				const novaData = new Date().toISOString();
				await updateDoc(doc(db, COL_FOLHAS, folha.id), {
					tipo: tipoDestino,
					dataModificacao: novaData
				});
				return { sucesso: true, folha: { ...folha, tipo: tipoDestino, dataModificacao: novaData } };
			}

			// Remota → privada: copia localmente; só depois apaga a remota (vai para bin-folhas)
			const local = { ...folha, tipo: "privada" };
			delete local.codigoSalt;
			delete local.codigoHash;
			delete local.dataModificacao;
			window.Cancioneiro.folhas.importar(local);

			const apagada = await this.apagarFolha(folha);
			if (!apagada.sucesso) {
				return {
					sucesso: false,
					erro: `A cópia privada foi criada, mas a folha remota não foi apagada: ${apagada.erro}`
				};
			}
			return { sucesso: true, folha: window.Cancioneiro.folhas.obter(folha.id) };
		} catch (error) {
			console.error(`Erro ao mover folha de ${tipoOrigem} para ${tipoDestino}:`, error);
			return { sucesso: false, erro: error.message || "Erro desconhecido" };
		}
	},

	// ===== Autenticação Admin =====

	/**
	 * Autentica como administrador. A sessão acaba ao fechar o separador ou ao fim de 8 horas.
	 */
	authAdmin: async function () {
		if (this.isAdminAuthenticated()) {
			return { sucesso: true, ja_autenticado: true };
		}

		const codigo = prompt("Código de administrador:");
		if (!codigo) return { sucesso: false, erro: "Código não fornecido" };

		try {
			await persistenciaPronta;
			const cred = await signInWithEmailAndPassword(auth, EMAIL_ADMIN, codigo.trim());
			if (cred.user.uid !== UID_ADMIN) {
				await signOut(auth);
				return { sucesso: false, erro: "Esta conta não é de administrador" };
			}
			const token = await cred.user.getIdTokenResult();
			adminLoginEm = Date.parse(token.authTime);
			agendarFimSessaoAdmin();

			return { sucesso: true, mensagem: "Bem-vindo, administrador!", usuario: cred.user.email };
		} catch (error) {
			console.error("Erro na autenticação admin:", error);
			let mensagemErro = "Erro na autenticação";
			if (["auth/wrong-password", "auth/invalid-credential", "auth/invalid-login-credentials"].includes(error.code)) {
				mensagemErro = "Código incorreto";
			} else if (error.code === "auth/user-not-found") {
				mensagemErro = "Admin não encontrado";
			}
			return { sucesso: false, erro: mensagemErro };
		}
	},

	/**
	 * Verifica se o utilizador está autenticado como admin (conta certa e login há menos de 8 h)
	 */
	isAdminAuthenticated: function () {
		return Boolean(
			auth.currentUser &&
			auth.currentUser.uid === UID_ADMIN &&
			adminLoginEm &&
			Date.now() - adminLoginEm < DURACAO_ADMIN_MS
		);
	},

	logoutAdmin: async function () {
		try {
			await signOut(auth);
			adminLoginEm = null;
			clearTimeout(temporizadorAdmin);
			return { sucesso: true, mensagem: "Logout realizado com sucesso" };
		} catch (error) {
			console.error("Erro ao fazer logout:", error);
			return { sucesso: false, erro: "Erro ao fazer logout" };
		}
	},

	getAdminEmail: function () {
		return this.isAdminAuthenticated() ? auth.currentUser.email : null;
	}
};
