// pesquisa.js — Componente de pesquisa de cânticos (página inicial, índice, adicionar cântico)

import { sinalPagina } from "./router.js";
import { preferencias } from "./preferencias.js";
import { tonalidade, converterAcorde, escaparHtml } from "./parser.js";

export class Pesquisa {
	constructor(container, indice, aoSelecionar, opcoes = {}) {
		this.container = typeof container === 'string' ? document.getElementById(container) : container;
		this.indice = indice;
		this.aoSelecionar = aoSelecionar;
		this.termo = "";
		this.categoriasAtivas = new Set();
		// opcoes.antesDaLista: elemento posto entre os filtros e a lista (folhas na página inicial)
		// opcoes.aoFiltrar(ativo): avisa quando há (ou deixa de haver) texto ou categorias escolhidas
		this.opcoes = opcoes;

		this.todasCategorias = new Set();
		this.indice.forEach(c => c.categorias?.forEach(cat => this.todasCategorias.add(cat)));
		this.categoriasOrd = Array.from(this.todasCategorias).sort();

		this.renderizarEstrutura();
		this.ligarEventos();
		this.renderizarLista();
	}

	renderizarEstrutura() {
		this.container.innerHTML = `
			<div class="pesquisa-wrapper">
				<input type="text" class="pesquisa-input" placeholder="🔍  Procurar por título, autor ou categoria">
				<div class="pesquisa-filtros"></div>
				<ul class="pesquisa-lista"></ul>
			</div>
		`;
		this.input = this.container.querySelector('.pesquisa-input');
		this.lista = this.container.querySelector('.pesquisa-lista');
		this.input.setAttribute("aria-label", "Pesquisar cânticos");
		if (this.opcoes.antesDaLista) this.lista.before(this.opcoes.antesDaLista);
		this.renderizarFiltros();
	}

	renderizarFiltros() {
		const fContainer = this.container.querySelector('.pesquisa-filtros');
		
		let html = `<button class="filtro-btn ${this.categoriasAtivas.size === 0 ? 'ativo' : ''}" data-acao="limpar">Todos</button>`;
		
		this.categoriasAtivas.forEach(cat => {
			html += `<button class="filtro-btn ativo" data-acao="remover" data-categoria="${escaparHtml(cat)}">${escaparHtml(cat)} ✕</button>`;
		});

		const disponiveis = this.categoriasOrd.filter(cat => !this.categoriasAtivas.has(cat));
		
		if (disponiveis.length > 0) {
			html += `
			<div class="filtro-dropdown-container">
				<button class="filtro-btn filtro-mais">...</button>
				<div class="filtro-dropdown dropdown oculto" style="max-height: 250px; overflow-y: auto;">
					${disponiveis.map(cat => `<div class="filtro-drop-item" data-acao="adicionar" data-categoria="${escaparHtml(cat)}">${escaparHtml(cat)}</div>`).join('')}
				</div>
			</div>`;
		}

		fContainer.innerHTML = html;
		this.filtros = fContainer;
		this.btnMais = fContainer.querySelector('.filtro-mais');
		this.dropdown = fContainer.querySelector('.filtro-dropdown');
	}

	ligarEventos() {
		this.input.addEventListener("input", () => {
			this.termo = this.input.value.toLowerCase();
			this.renderizarLista();
		});

		this.filtros.addEventListener("click", (e) => {
			if (e.target.classList.contains('filtro-mais')) {
				if (this.dropdown) this.dropdown.classList.toggle('oculto');
				return;
			}

			const acao = e.target.dataset.acao;
			if (!acao) return;

			if (acao === 'limpar') {
				this.categoriasAtivas.clear();
			} else if (acao === 'adicionar') {
				this.categoriasAtivas.add(e.target.dataset.categoria);
			} else if (acao === 'remover') {
				this.categoriasAtivas.delete(e.target.dataset.categoria);
			}

			this.renderizarFiltros();
			this.renderizarLista();
		});

		// Sai sozinho ao mudar de página (ver router.js)
		document.addEventListener('click', (e) => {
			if (this.dropdown && !this.dropdown.contains(e.target) && e.target !== this.btnMais) {
				this.dropdown.classList.add('oculto');
			}
		}, { signal: sinalPagina() });
	}

	renderizarLista() {
		this.lista.innerHTML = "";
		this.opcoes.aoFiltrar?.(Boolean(this.termo) || this.categoriasAtivas.size > 0);
		const filtrados = this.indice.filter(c => {
			const titulo = (c.titulo || c.title || "").toLowerCase();
			const autor = (c.autor || "").toLowerCase();
			const subtitulo = (c.subtitulo || c.subtitle || "").toLowerCase();
			
			const matchTexto = !this.termo ||
				titulo.includes(this.termo) ||
				autor.includes(this.termo) ||
				subtitulo.includes(this.termo) ||
				(c.categorias || []).some(cat => cat.toLowerCase().includes(this.termo));
				
			let matchContagem = 0;
            if (this.categoriasAtivas.size > 0) {
                matchContagem = (c.categorias || []).filter(cat => this.categoriasAtivas.has(cat)).length;
                // Se houverem filtros ativos, tem de corresponder a pelo menos um
                if (matchContagem === 0) return false;
            }
            
            if (matchTexto) {
                c._matchContagem = matchContagem; // Guarda o número de correspondências para a ordenação
                return true;
            }
            return false;
        });

        // Ordena primeiro pelos que têm mais categorias correspondentes (todos > alguns) e depois alfabeticamente
        filtrados.sort((a, b) => {
            if (b._matchContagem !== a._matchContagem) {
                return b._matchContagem - a._matchContagem;
            }
            const tituloA = (a.titulo || a.title || "").toLowerCase();
            const tituloB = (b.titulo || b.title || "").toLowerCase();
            return tituloA.localeCompare(tituloB);
        });

		if (filtrados.length === 0) {
			this.lista.innerHTML = "<li class='pesquisa-vazio'>Nenhum cântico encontrado.</li>";
			return;
		}

		const notacao = preferencias.obter("notacao");

		filtrados.forEach(cantico => {
			// "Mi (Dó · capo 4)" quando o cântico tem capo; senão, só o tom
			const t = tonalidade({ tom: cantico.tom, capoOriginal: cantico.capo });
			const soa = converterAcorde(t.soa, notacao);
			const tomHtml = t.capo
				? `${escaparHtml(soa)} <small>(${escaparHtml(converterAcorde(t.formas, notacao))} · capo ${t.capo})</small>`
				: escaparHtml(soa);

			const li = document.createElement("li");
			li.className = "pesquisa-item";
			li.dataset.canticoId = cantico.id;
			// Ordena uma cópia: não mexe na ordem das categorias do índice
			const categorias = [...(cantico.categorias || [])].sort();
			
			const meta = [cantico.autor, categorias.join(", ")].filter(Boolean).join(" · ");
			li.tabIndex = 0;
			li.setAttribute("role", "button");
			li.innerHTML = `
				<div class="pesquisa-info">
					<span class="pesquisa-titulo">${escaparHtml(cantico.titulo)}${cantico.subtitulo ? ` <span class="pesquisa-subtitulo">(${escaparHtml(cantico.subtitulo)})</span>` : ''}</span>
					${meta ? `<span class="pesquisa-meta">${escaparHtml(meta)}</span>` : ""}
				</div>
				${soa ? `<span class="pesquisa-tom">${tomHtml}</span>` : ""}
			`;
			li.addEventListener("click", () => this.aoSelecionar(cantico));
			li.addEventListener("keydown", (e) => { if (e.key === "Enter") this.aoSelecionar(cantico); });
			this.lista.appendChild(li);
		});
	}
}
