// =============================================================================
// parser.js — Parser de ChordPro para o Cancioneiro
// Só lógica: não usa document, window nem preferências (quem chama passa a notação
// e os acordes). Por isso pode ser testado em Node (ver testes-app/unidades.test.mjs).
// =============================================================================

// -----------------------------------------------------------------------------
// SECÇÃO 1: Modelo de acordes (ler, escrever, transpor, converter notação)
// -----------------------------------------------------------------------------
//
// Um acorde lê-se uma só vez para { letra, acidente, altura, sufixo }:
//   letra    0..6 (C D E F G A B / Dó Ré Mi Fá Sol Lá Si)
//   acidente -1 (♭), 0 ou 1 (#)
//   altura   0..11 (C = 0, C# = 1, … B = 11)
//   sufixo   o resto ("m", "7", "maj7", "sus4"…)
// Aceita "b" e "♭" (os cânticos antigos usam "b"), "#" e a notação latina.
// Escreve-se sempre com "♭" (decisão da fase 5).

const LETRAS = ["C", "D", "E", "F", "G", "A", "B"];
const NOMES_LATINOS = ["Dó", "Ré", "Mi", "Fá", "Sol", "Lá", "Si"];
const ALTURAS_NATURAIS = [0, 2, 4, 5, 7, 9, 11];

// Tons que se escrevem com bemóis ou com sustenidos (pela altura da tónica).
// Dó e Lá m não têm nenhum: aí cada acorde mantém o acidente que tinha.
// Fá# / Sol♭ escreve-se Fá#; Ré# m / Mi♭ m escreve-se Mi♭ m.
const TONS_MAIORES_BEMOIS = new Set([5, 10, 3, 8, 1]);			// F B♭ E♭ A♭ D♭
const TONS_MAIORES_SUSTENIDOS = new Set([7, 2, 9, 4, 11, 6]);	// G D A E B F#
const TONS_MENORES_BEMOIS = new Set([2, 7, 0, 5, 10, 3]);		// Dm Gm Cm Fm B♭m E♭m
const TONS_MENORES_SUSTENIDOS = new Set([4, 11, 6, 1, 8]);		// Em Bm F#m C#m G#m

function mod12(n) {
	return ((Math.round(Number(n) || 0) % 12) + 12) % 12;
}

/**
 * Lê um acorde simples (sem espaços nem barras). Devolve null se não for um acorde.
 *   lerAcorde("Bbm7") → { letra: 6, acidente: -1, altura: 10, sufixo: "m7" }
 *   lerAcorde("Fá#")  → { letra: 3, acidente: 1, altura: 6, sufixo: "" }
 */
export function lerAcorde(texto) {
	if (typeof texto !== "string" || texto === "") return null;
	let letra = NOMES_LATINOS.findIndex(nome => texto.startsWith(nome));
	let resto;
	if (letra !== -1) {
		resto = texto.slice(NOMES_LATINOS[letra].length);
	} else {
		letra = LETRAS.indexOf(texto[0]);
		if (letra === -1) return null;
		resto = texto.slice(1);
	}
	let acidente = 0;
	if (resto[0] === "#" || resto[0] === "♯") acidente = 1;
	else if (resto[0] === "b" || resto[0] === "♭") acidente = -1;
	if (acidente) resto = resto.slice(1);
	return { letra, acidente, altura: mod12(ALTURAS_NATURAIS[letra] + acidente), sufixo: resto };
}

// Nome de uma nota na notação pedida
function nomeNota(letra, acidente, notacao) {
	const base = notacao === "latino" ? NOMES_LATINOS[letra] : LETRAS[letra];
	return base + (acidente > 0 ? "#" : acidente < 0 ? "♭" : "");
}

// Letra e acidente para uma altura: natural se der; senão, com a alteração pedida
function notaDaAltura(altura, alteracao) {
	const natural = ALTURAS_NATURAIS.indexOf(altura);
	if (natural !== -1) return { letra: natural, acidente: 0 };
	return alteracao === "♭"
		? { letra: ALTURAS_NATURAIS.indexOf(mod12(altura + 1)), acidente: -1 }
		: { letra: ALTURAS_NATURAIS.indexOf(mod12(altura - 1)), acidente: 1 };
}

/**
 * Escreve um acorde lido com lerAcorde().
 * opcoes: semitons (transposição), alteracao ("♭", "#" ou null), notacao ("anglo"/"latino").
 * Sem transposição, mantém a nota como estava escrita (só "b" passa a "♭").
 * Com transposição e sem alteracao, segue o acidente do acorde original (♭ → ♭; senão #).
 */
export function escreverAcorde(acorde, { semitons = 0, alteracao = null, notacao = "anglo" } = {}) {
	let nota = acorde;
	if (mod12(semitons) !== 0) {
		const preferida = alteracao || (acorde.acidente < 0 ? "♭" : "#");
		nota = notaDaAltura(mod12(acorde.altura + semitons), preferida);
	}
	return nomeNota(nota.letra, nota.acidente, notacao) + acorde.sufixo;
}

/**
 * Aplica fn a cada acorde de um texto entre [ ]: separa por espaços ("A D G"),
 * barras ("A/C#") e tira parênteses ("(Am"). O que não é acorde fica igual ("x2", "(/").
 */
function mapearAcordes(texto, fn) {
	if (typeof texto !== "string" || texto === "") return texto || "";
	return texto.split(/(\s+|\/)/).map(parte => {
		const m = parte.match(/^([(\[]*)(.*?)([)\]]*)$/);
		const acorde = m && lerAcorde(m[2]);
		return acorde ? m[1] + fn(acorde) + m[3] : parte;
	}).join("");
}

/** Transpõe e escreve todos os acordes de um texto (ver escreverAcorde) */
export function apresentarAcordes(texto, opcoes = {}) {
	return mapearAcordes(texto, acorde => escreverAcorde(acorde, opcoes));
}

/**
 * Converte um acorde para uma notação (lê as duas).
 *   converterAcorde("Am", "latino")  → "Lám"
 *   converterAcorde("Bb", "latino")  → "Si♭"
 *   converterAcorde("Lám", "anglo")  → "Am"
 *
 * @param {string} acorde - O acorde a converter (ex: "Am", "F#7", "Lám", "(A D/F#)")
 * @param {"latino"|"anglo"} para - Notação de destino
 */
export function converterAcorde(acorde, para) {
	return apresentarAcordes(acorde, { notacao: para });
}

// --- Tons ---

// "m", "m7", "min" são menores; "maj7" não
function sufixoMenor(sufixo) {
	return /^m(?!aj)/.test(sufixo || "");
}

function alteracaoDaAltura(altura, menor) {
	if (menor) {
		if (TONS_MENORES_BEMOIS.has(altura)) return "♭";
		if (TONS_MENORES_SUSTENIDOS.has(altura)) return "#";
	} else {
		if (TONS_MAIORES_BEMOIS.has(altura)) return "♭";
		if (TONS_MAIORES_SUSTENIDOS.has(altura)) return "#";
	}
	return null;
}

/**
 * Como se escrevem os acidentes num tom: "♭" (Fá, Si♭, Ré m…), "#" (Sol, Ré, Mi m…)
 * ou null (Dó, Lá m, ou tom que não se lê).
 */
export function alteracaoDoTom(tom) {
	const lido = lerAcorde(String(tom || "").trim());
	return lido ? alteracaoDaAltura(lido.altura, sufixoMenor(lido.sufixo)) : null;
}

/**
 * Transpõe um tom, escrito como se escreve nesse tom (em notação anglo-saxónica).
 *   transporTom("C", 5) → "F";  transporTom("C", 10) → "B♭";  transporTom("Am", 6) → "E♭m"
 */
export function transporTom(tom, semitons = 0) {
	if (!tom) return "";
	return mapearAcordes(String(tom).trim(), acorde => {
		if (mod12(semitons) === 0) return escreverAcorde(acorde);
		const altura = mod12(acorde.altura + semitons);
		const alteracao = alteracaoDaAltura(altura, sufixoMenor(acorde.sufixo));
		return escreverAcorde(acorde, { semitons, alteracao });
	});
}

// --- Capo ---

/** Capo como número de 0 a 11 ("4" → 4; vazio, inválido ou fora → 0) */
export function lerCapo(valor) {
	const n = parseInt(valor, 10);
	return Number.isFinite(n) && n > 0 && n < 12 ? n : 0;
}

/**
 * O que se toca, a partir do cântico e da escolha de quem toca.
 *   tom          - tom das formas escritas (campo tom / {key})
 *   capoOriginal - capo do cântico
 *   semitons     - quanto sobe o tom que soa (o − / +)
 *   capo         - capo escolhido (null / undefined = o do cântico)
 * Devolve { capo, desvio, soa, formas }:
 *   desvio - semitons a aplicar aos acordes escritos (tom que soa − capo)
 *   soa    - tom que soa; formas - tom das formas tocadas
 *   Ex.: grão de trigo (C, capo 4), sem escolha → { capo: 4, desvio: 0, soa: "E", formas: "C" }
 */
export function tonalidade({ tom = "", capoOriginal = 0, semitons = 0, capo = null } = {}) {
	const original = lerCapo(capoOriginal);
	const escolhido = capo === null || capo === undefined || capo === "" ? original : lerCapo(capo);
	const desvio = (Number(semitons) || 0) + original - escolhido;
	return {
		capo: escolhido,
		desvio,
		soa: transporTom(tom, (Number(semitons) || 0) + original),
		formas: transporTom(tom, desvio)
	};
}

/**
 * Tom para mostrar: "Mi (Dó · capo 4)", ou só "Mi" sem capo.
 * @param {object} t - resultado de tonalidade()
 */
export function descreverTom(t, notacao = "anglo") {
	if (!t || !t.soa) return "";
	const soa = converterAcorde(t.soa, notacao);
	return t.capo ? `${soa} (${converterAcorde(t.formas, notacao)} · capo ${t.capo})` : soa;
}

// -----------------------------------------------------------------------------
// SECÇÃO 2: Parser de uma linha com acordes
// -----------------------------------------------------------------------------

/**
 * Faz parse de uma linha ChordPro com acordes embutidos.
 * Exemplo:
 *   "[Am]Senhor, [F]eu te a[C]mo"
 * Devolve um array de tokens:
 *   [
 *     { chord: "Am", text: "Senhor, " },
 *     { chord: "F",  text: "eu te a"  },
 *     { chord: "C",  text: "mo"       }
 *   ]
 *
 * Se uma sílaba não tem acorde, o campo chord é null:
 *   "Texto sem acordes" → [{ chord: null, text: "Texto sem acordes" }]
 *
 * @param {string} linha - Uma linha de texto ChordPro
 * @returns {Array<{chord: string|null, text: string}>}
 */
export function parseLinha(linha) {
	const tokens = [];
	// Expressão regular que encontra [ACORDE] seguido de texto (possivelmente vazio)
	const regex = /\[([^\]]+)\]([^\[]*)/g;
	let match;
	let posicao = 0;

	// Verifica se a linha começa com texto antes do primeiro acorde
	const primeiroAcorde = linha.indexOf("[");
	if (primeiroAcorde > 0) {
	tokens.push({ chord: null, text: linha.slice(0, primeiroAcorde) });
	posicao = primeiroAcorde;
	}

	// Itera sobre todos os pares [acorde]texto
	while ((match = regex.exec(linha)) !== null) {
	tokens.push({
		chord: match[1], // o acorde dentro de []
		text: match[2]   // o texto que se segue ao acorde
	});
	posicao = regex.lastIndex;
	}

	// Se a linha não tem nenhum acorde, devolve-a como texto simples
	if (tokens.length === 0) {
	tokens.push({ chord: null, text: linha });
	}

	return tokens;
}

// -----------------------------------------------------------------------------
// SECÇÃO 3: Parser principal — transforma um ficheiro .cho num objeto JS
// -----------------------------------------------------------------------------

/**
 * Faz parse de um ficheiro ChordPro completo.
 *
 * @param {string} texto - O conteúdo completo do ficheiro .cho
 * @returns {{
 *   meta: {title: string, key: string, author: string, [key: string]: string},
 *   sections: Array<{type: string, label: string, lines: Array}>
 * }}
 */
export function parseChordPro(texto) {
	const resultado = {
	meta: {},
	sections: []
	};

	const linhas = texto.split("\n");
	let seccaoAtual = null; // a secção que está a ser construída

	for (let linha of linhas) {
		linha = linha.trim();

		// Ignora linhas vazias fora de uma secção
		// (dentro de uma secção, linhas vazias são separadores de estrofes)
		if (linha === "") {
			if (seccaoAtual) {
			// Linha vazia dentro de uma secção: adiciona marcador de parágrafo
			// (útil para separar blocos de texto dentro da mesma secção)
				seccaoAtual.lines.push(null);
			}
			continue;
		}

		// --- Diretivas: linhas que começam e terminam com {} ---
		if (linha.startsWith("{") && linha.endsWith("}")) {
			const interior = linha.slice(1, -1); // remove as chavetas
			const duaPontos = interior.indexOf(":");

			let chave, valor;
			if (duaPontos !== -1) {
				chave = interior.slice(0, duaPontos).trim().toLowerCase();
				valor = interior.slice(duaPontos + 1).trim();
			} else {
				chave = interior.trim().toLowerCase();
				valor = "";
			}

			// Diretivas de metadados
			if (["title", "t", "subtitle", "key", "author", "composer",
						"capo", "tempo", "time", "duration"].includes(chave)) {
				// Normaliza aliases comuns
				if (chave === "t") chave = "title";
				resultado.meta[chave] = valor;
				continue;
			}

			// Diretivas de início de secção
			if (chave === "start_of_verse" || chave === "sov") {
				seccaoAtual = { type: "verse", label: valor || "Estrofe", lines: [] };
				continue;
			}
			if (chave === "start_of_chorus" || chave === "soc") {
				seccaoAtual = { type: "chorus", label: valor || "Refrão", lines: [] };
				continue;
			}
			if (chave === "start_of_bridge" || chave === "sob") {
				seccaoAtual = { type: "bridge", label: valor || "Ponte", lines: [] };
				continue;
			}

			// Diretivas de fim de secção
			if (["end_of_verse", "eov", "end_of_chorus", "eoc",
						"end_of_bridge", "eob"].includes(chave)) {
				if (seccaoAtual) {
					resultado.sections.push(seccaoAtual);
					seccaoAtual = null;
				}
				continue;
			}

			// Comentário inline (aparece como nota na letra)
			if (chave === "comment" || chave === "c") {
				const linhaComentario = [{ chord: null, text: valor, isComment: true }];
				if (seccaoAtual) {
					seccaoAtual.lines.push(linhaComentario);
				}
				continue;
			}

			// Diretiva desconhecida — guarda mesmo assim para não perder informação
			resultado.meta[`_${chave}`] = valor;
			continue;
		}

		// --- Linha de letra (com ou sem acordes) ---
		const tokens = parseLinha(linha);

		if (seccaoAtual) {
			seccaoAtual.lines.push(tokens);
		} else {
			// Linha fora de qualquer secção — cria uma secção genérica
			// (útil para ficheiros .cho simples sem diretivas de estrutura)
			seccaoAtual = { type: "verse", label: "", lines: [tokens] };
		}
	}

	// Se o ficheiro terminou sem diretiva de fecho, guarda a secção pendente
	if (seccaoAtual) {
		resultado.sections.push(seccaoAtual);
	}

	return resultado;
}


// -----------------------------------------------------------------------------
// SECÇÃO 4: Transposição de acordes
// -----------------------------------------------------------------------------

/**
 * Transpõe um acorde (ou vários: "A D/F#", "(B F G)") um número de semitons.
 *   transporAcorde("Am", 2)       → "Bm"
 *   transporAcorde("Bb", 2)       → "C"
 *   transporAcorde("F", 5, "♭")   → "B♭"   (alteracao: como se escreve o tom de destino)
 *
 * @param {string} acorde - Acorde (anglo-saxónico ou latino)
 * @param {number} semitons - Número de semitons (positivo = sobe, negativo = desce)
 * @param {"♭"|"#"|null} alteracao - ver alteracaoDoTom(); null = segue o acorde original
 * @returns {string} em notação anglo-saxónica
 */
export function transporAcorde(acorde, semitons, alteracao = null) {
	return apresentarAcordes(String(acorde ?? "").trim(), { semitons, alteracao });
}

// -----------------------------------------------------------------------------
// SECÇÃO 5: RENDERIZAR CÂNTICO
// ------------------------------------------------------------------------------

/**
 * Escapa texto para ser posto dentro de HTML (conteúdo ou valor de atributo entre aspas).
 * Usar SEMPRE que texto vindo da base de dados, do localStorage ou de ficheiros
 * entra num innerHTML: impede que esse texto corra como código.
 */
export function escaparHtml(valor) {
	if (valor === null || valor === undefined) return "";
	return String(valor)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/**
 * Renderiza uma linha de tokens ChordPro como HTML.
 * Cada token com acorde gera um <span> com o acorde por cima e a sílaba por baixo.
 *
 * @param {Array} tokens - Array de tokens {chord, text} do parser
 * @param {boolean} mostrarAcordes
 * @param {string} notacao - "anglo" ou "latino"
 * @param {number} semitons - transposição a aplicar
 * @param {"♭"|"#"|null} alteracao - como se escrevem os acidentes no tom de destino
 * @returns {string} HTML da linha
 */
export function renderizarLinha(tokens, mostrarAcordes, notacao, semitons, alteracao = null) {
	// Linha de comentário
	if (tokens.length === 1 && tokens[0].isComment) {
		return `<div class="linha-comentario">${escaparHtml(tokens[0].text)}</div>`;
	}

	const linhaTemAcordes = tokens.some(token => token.chord);
	const espacoParaAcordes = mostrarAcordes && linhaTemAcordes;

	let html = '<div class="linha-letra">';

	// Palavras (fase 6a): o texto de cada token divide-se nos espaços (o acorde fica no 1.º pedaço)
	// e os pedaços juntam-se por palavra. Quando a letra tem tamanho fixo e a linha não cabe,
	// a linha só parte entre palavras ("novo dia"), nunca a meio ("novo d / ia").
	// O pedaço do acorde fica com pelo menos tantas letras como o acorde (senão ficava um buraco).
	const pedacos = [];
	for (const token of tokens) {
		const acorde = token.chord && mostrarAcordes ? apresentarAcordes(token.chord, { semitons, alteracao, notacao }) : null;
		const partes = String(token.text ?? "").split(/(?<=\s)/);
		let primeiro = partes.shift() ?? "";
		while (acorde && partes.length && primeiro.length < acorde.length + 1) primeiro += partes.shift();
		pedacos.push({ chord: token.chord, acorde, text: primeiro });
		partes.forEach(texto => pedacos.push({ chord: null, acorde: null, text: texto }));
	}
	let anterior = null;

	for (const token of pedacos) {
		const comecaPalavra = anterior === null || /\s$/.test(anterior.text);
		if (comecaPalavra) html += (anterior === null ? "" : "</span>") + '<span class="palavra">';
		anterior = token;
		if (token.acorde) {
			// Já transposto e na notação escolhida (acima)
			html += `<span class="token">
			<span class="acorde">${escaparHtml(token.acorde)}</span>
			<span class="silaba">${escaparHtml(token.text) || "\u00A0"}</span>
			</span>`;
		} else {
			// Sem acorde — texto simples (mas com espaço reservado se acordes visíveis)
			html += `<span class="token">
			${espacoParaAcordes ? '<span class="acorde acorde-vazio">\u00A0</span>' : ''}
			<span class="silaba">${escaparHtml(token.text)}</span>
			</span>`;
		}
	}

	if (anterior !== null) html += "</span>";
	html += '</div>';
	return html;
}


/**
 * Renderiza um cântico completo a partir dos dados do parser.
 * Cada secção é um <div> com classe "seccao" e tipo específico (ex: "seccao-verse").
 * As linhas de cada secção são renderizadas com renderizarLinha().
 * 
 * @param {object} dados - Resultado do parseChordPro()
 * @param {number} semitons - transposição
 * @param {string[]|null} seccoesPermitidas - etiquetas a mostrar (null = todas)
 * @param {{notacao?: "anglo"|"latino", mostrarAcordes?: boolean, tom?: string}} opcoes - ver preferencias.opcoesDesenho()
 *   tom: tom das formas escritas (sem ele, lê-se o {key} do cântico); diz se a
 *   transposição escreve bemóis ou sustenidos (o tom de destino decide)
 * @returns {string} HTML das secções (quem chama põe-no dentro de um .cantico-letra)
 */
export function renderizarCantico(dados, semitons = 0, seccoesPermitidas = null, opcoes = {}) {
	const notacao         = opcoes.notacao || "anglo";
	const mostrarAcordes  = opcoes.mostrarAcordes ?? true;
	const tom             = opcoes.tom || dados.meta?.key || "";
	const alteracao       = tom ? alteracaoDoTom(transporTom(tom, semitons)) : null;

	// Devolve só as secções: quem chama põe-nas dentro do seu próprio .cantico-letra
	const partes = [];

	for (const seccao of dados.sections) {
		if (seccoesPermitidas !== null) {
			// O editor grava "" para secções sem etiqueta; versões antigas gravavam "(sem etiqueta)"
			const label = seccao.label || "";
			const permitida = seccoesPermitidas.includes(label) ||
				(!label && seccoesPermitidas.includes("(sem etiqueta)"));
			if (!permitida) continue;
		}

		const soAcordes = seccao.lines.every(linha => linha && linha.length === 1 && linha[0].chord);
		if (soAcordes && !mostrarAcordes) {
			// Se a secção tem apenas acordes e a opção de mostrar acordes está desativada, oculta a secção inteira
			continue;
		}

		let html = `<div class="seccao seccao-${escaparHtml(seccao.type)}">`;

		// Etiqueta da secção (ex: "Estrofe 1", "Refrão")
		if (seccao.label) {
			html += `<div class="seccao-label">${escaparHtml(seccao.label)}</div>`;
		}

		for (const linha of seccao.lines) {
			if (linha === null) {
				// Linha vazia — separador de parágrafo
				html += '<div class="linha-vazia"></div>';
			} else {
				html += renderizarLinha(linha, mostrarAcordes, notacao, semitons, alteracao);
			}
		}

		partes.push(html + "</div>");
	}

	return partes.length ? partes.join("") : "Erro a renderizar cântico.";
}

/**
 * Tom para mostrar: transposto e na notação escolhida.
 *   apresentarTom("G", 2, "latino") → "Lá"
 */
export function apresentarTom(tom, semitons = 0, notacao = "anglo") {
	if (!tom) return "";
	return converterAcorde(transporTom(tom, semitons || 0), notacao);
}
