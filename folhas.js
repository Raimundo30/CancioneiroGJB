// folhas.js — Gestão de folhas de cânticos no localStorage

window.Cancioneiro = window.Cancioneiro || {};

window.Cancioneiro.estadoFolha = window.Cancioneiro.estadoFolha || {
	folha: null,
	indice: [],
	canticosCache: {},
	momentoAtivo: 0,
	verPaginas: false,
	ocultarLocal: null,	// menu "Mostrar": escolha deste dispositivo para a folha aberta (null = predefinição da folha)
	tonsDaFolha: {}		// tons definidos no editor da folha (para o "Repor" da transposição)
};

function obterEstadoFolha() {
	return window.Cancioneiro.estadoFolha;
}

window.Cancioneiro.folhas = (function () {

	const MOMENTOS_BASE = [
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
	const KEY_PARTILHADAS = "folhas_partilhadas";
	const KEY_RECUPERACAO = "folhas_privadas_recuperacao";
	const KEY_RECICLAGEM = "folhas_privadas_reciclagem";
	const DIAS_RECICLAGEM = 30;

	// Lê uma lista do localStorage. Se o conteúdo estiver corrompido, guarda-o à parte
	// (para não ser apagado pela gravação seguinte) e começa uma lista vazia.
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
			alert("Os dados das folhas privadas neste dispositivo estavam danificados. " +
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
			alert("Não foi possível guardar neste dispositivo (o espaço de armazenamento do browser pode estar cheio). " +
				"A última alteração não foi gravada.");
			return false;
		}
	}

	function carregarTodas() {
		return lerLista(KEY_PRIVADAS);
	}

	function guardarTodas(folhas) {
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

	function listar() {
		// DEBUG DEVIDO A UPDATE: Migra folhas antigas e normaliza tipo: "privada"
		const folhasAntigas = localStorage.getItem("cancioneiro_folhas");
		if (folhasAntigas) {
			const parsedAntigas = JSON.parse(folhasAntigas).map(f => ({
				...f,
				tipo: "privada"
			}));

			// Carregar as que já existem em KEY_PRIVADAS
			const existentes = localStorage.getItem(KEY_PRIVADAS);
			const parsedExistentes = existentes ? JSON.parse(existentes) : [];

			// Fazer MERGE (juntar) em vez de sobrescrever
			const merged = [...parsedExistentes, ...parsedAntigas];
			localStorage.setItem(KEY_PRIVADAS, JSON.stringify(merged));
			localStorage.removeItem("cancioneiro_folhas");
		}
		// FIM DO DEBUG

		// Carregar privadas e normalizar
		const parsed_privado = carregarTodas();
		const lista_privada = parsed_privado.map(f => ({
			...f,
			tipo: "privada"
		}));

		// Carregar partilhadas
		const guardado_partilhado = localStorage.getItem(KEY_PARTILHADAS);
		const lista_partilhada = guardado_partilhado ? JSON.parse(guardado_partilhado).map(f => f) : [];

		return {
			privada: lista_privada,
			partilhada: lista_partilhada
		};
	}

	function obter(id) {
		return carregarTodas().find(f => f.id === id) || null;
	}

	function criar(titulo, data, notas) {
		const folhas = carregarTodas();
		const novaFolha = {
			id: gerarId(),
            tipo: "privada",
			titulo: titulo || "Nova folha",
			data: data || "",
			notas: notas || "",
			momentos: MOMENTOS_BASE.map(m => ({
				id: m.id,
				label: m.label,
				canticos: []
			}))
		};
		folhas.push(novaFolha);
		if (!guardarTodas(folhas)) return null;
		pedirArmazenamentoPersistente();
		return novaFolha;
	}

	function guardar(folhaAtualizada) {
		const folhas = carregarTodas();
		const indice = folhas.findIndex(f => f.id === folhaAtualizada.id);
		if (indice === -1) return false;
		folhas[indice] = folhaAtualizada;
		return guardarTodas(folhas);
	}

	// Retira a folha da lista (sem reciclagem). Usado quando a folha passa a remota.
	function apagar(id) {
		return guardarTodas(carregarTodas().filter(f => f.id !== id));
	}

	// ----- Reciclagem local (folhas privadas apagadas, durante 30 dias) -----

	function lerReciclagem() {
		const limite = Date.now() - DIAS_RECICLAGEM * 24 * 3600 * 1000;
		const lista = lerLista(KEY_RECICLAGEM);
		const validas = lista.filter(item => item?.folha?.id && new Date(item.apagadaEm).getTime() > limite);
		if (validas.length !== lista.length) gravarLista(KEY_RECICLAGEM, validas);
		return validas;
	}

	// Apaga uma folha privada, guardando-a na reciclagem local
	function apagarParaReciclagem(id) {
		const folha = obter(id);
		if (!folha) return false;
		const reciclagem = lerReciclagem().filter(item => item.folha.id !== id);
		reciclagem.push({ folha, apagadaEm: new Date().toISOString() });
		if (!gravarLista(KEY_RECICLAGEM, reciclagem)) return false;
		return apagar(id);
	}

	function listarReciclagem() {
		return lerReciclagem()
			.sort((a, b) => b.apagadaEm.localeCompare(a.apagadaEm))
			.map(item => ({
				...item,
				expiraEm: new Date(new Date(item.apagadaEm).getTime() + DIAS_RECICLAGEM * 24 * 3600 * 1000).toISOString()
			}));
	}

	function restaurarDaReciclagem(id) {
		const reciclagem = lerReciclagem();
		const item = reciclagem.find(x => x.folha.id === id);
		if (!item) return false;
		const folhas = carregarTodas();
		// Se já existir uma folha com o mesmo ID, a restaurada fica como cópia
		const folha = folhas.some(f => f.id === id)
			? { ...item.folha, id: gerarId(), titulo: `${item.folha.titulo} (restaurada)` }
			: item.folha;
		folhas.push({ ...folha, tipo: "privada" });
		if (!guardarTodas(folhas)) return false;
		return gravarLista(KEY_RECICLAGEM, reciclagem.filter(x => x.folha.id !== id));
	}

	function apagarDaReciclagem(id) {
		return gravarLista(KEY_RECICLAGEM, lerReciclagem().filter(x => x.folha.id !== id));
	}

	// ----- Exportar / importar folhas privadas -----

	function exportarPrivadas() {
		return {
			formato: "cancioneiro-folhas-privadas",
			versao: 1,
			exportadoEm: new Date().toISOString(),
			folhas: carregarTodas().map(f => ({ ...f, tipo: "privada" }))
		};
	}

	// Junta as folhas de um ficheiro exportado. Nunca apaga nem substitui folhas existentes:
	// uma folha igual é ignorada; uma diferente com o mesmo ID entra como cópia.
	// Devolve { sucesso, importadas, ignoradas, erro? }.
	function importarPrivadas(dados) {
		if (!dados || dados.formato !== "cancioneiro-folhas-privadas" || !Array.isArray(dados.folhas)) {
			return { sucesso: false, erro: "O ficheiro não é uma exportação de folhas privadas do Cancioneiro." };
		}
		const folhas = carregarTodas();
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
		if (importadas && !guardarTodas(folhas)) return { sucesso: false, erro: "Sem espaço para guardar." };
		return { sucesso: true, importadas, ignoradas };
	}

	// Guarda uma folha vinda de fora (ex.: remota → privada) mantendo o mesmo ID
	function importar(folha) {
		const folhas = carregarTodas().filter(f => f.id !== folha.id);
		folhas.push({ ...folha, tipo: "privada" });
		guardarTodas(folhas);
		return true;
	}

	function adicionarCantico(folhaId, momentoId, canticoId) {
		const folhas  = carregarTodas();
		const folha   = folhas.find(f => f.id === folhaId);
		if (!folha) return false;

		const momento = folha.momentos.find(m => m.id === momentoId);
		if (!momento) return false;

		if (momento.canticos.some(c => c.canticoId === canticoId)) return false;

		momento.canticos.push({
			canticoId,
			seccoes: null,
			tom: null,
			notas: ""
		});

		guardarTodas(folhas);
		return true;
	}

	function removerCantico(folhaId, momentoId, canticoId) {
		const folhas  = carregarTodas();
		const folha   = folhas.find(f => f.id === folhaId);
		if (!folha) return false;

		const momento = folha.momentos.find(m => m.id === momentoId);
		if (!momento) return false;

		momento.canticos = momento.canticos.filter(c => c.canticoId !== canticoId);
		guardarTodas(folhas);
		return true;
	}

	function obterMomentosBase() {
		return [...MOMENTOS_BASE];
	}

	return {
		KEY_PRIVADAS: KEY_PRIVADAS,
        KEY_PARTILHADAS: KEY_PARTILHADAS,
		listar,
		obter,
		criar,
		guardar,
		apagar,
		importar,
		apagarParaReciclagem,
		listarReciclagem,
		restaurarDaReciclagem,
		apagarDaReciclagem,
		exportarPrivadas,
		importarPrivadas,
		adicionarCantico,
		removerCantico,
		obterMomentosBase
	};

})();


async function carregarIndice() {
	return await window.Cancioneiro.dbApi.carregarIndice();
}

async function carregarCantico(canticoId) {
	const estadoFolha = obterEstadoFolha();

	if (estadoFolha.canticosCache[canticoId]) {
		return estadoFolha.canticosCache[canticoId];
	}

	const meta = estadoFolha.indice.find(c => c.id === canticoId);
	if (!meta) return null;

	const docData = await window.Cancioneiro.dbApi.carregarCantico(canticoId);
	if (!docData) return null;

	const dados = Cancioneiro.parser.parseChordPro(docData.conteudoChordPro);
	
	estadoFolha.canticosCache[canticoId] = { meta, dados };
	
	return estadoFolha.canticosCache[canticoId];
}

// Gravações em fila: uma de cada vez, por ordem. Se já houver uma à espera, junta-se a ela
// (grava o estado mais recente da folha). Evita gravações sobrepostas e falsos conflitos.
let _ultimaGravacao = Promise.resolve(true);
let _gravacaoPendente = null;

function gravarAlteracoes() {
	if (_gravacaoPendente) return _gravacaoPendente;
	const pendente = _ultimaGravacao.then(() => {
		_gravacaoPendente = null;
		return _gravarAgora();
	});
	_gravacaoPendente = pendente;
	_ultimaGravacao = pendente.catch(() => false);
	return pendente;
}

async function _gravarAgora() {
	const estadoFolha = obterEstadoFolha();
	if (!estadoFolha.folha) return false;

	if (estadoFolha.folha.tipo === "privada") {
		return window.Cancioneiro.folhas.guardar(estadoFolha.folha);
	}

	let resultado;
	try {
		resultado = await window.Cancioneiro.dbApi.atualizarFolha(estadoFolha.folha);
	} catch (e) {
		console.error("Erro a atualizar folha partilhada:", e);
		resultado = { sucesso: false, erro: e.message };
	}

	if (resultado?.conflito) {
		alert(resultado.erro + "\n\nA página vai ser recarregada para mostrar a versão atual. " +
			"A sua última alteração não foi gravada; volte a fazê-la, se ainda for precisa.");
		location.reload();
		return false;
	}

	if (!resultado?.sucesso) {
		alert("Não foi possível guardar as alterações: " + (resultado?.erro || "erro desconhecido"));
		return false;
	}
	return true;
}
