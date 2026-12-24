import type { FastifyInstance } from 'fastify';
import { html } from '../../http/html.ts';
import { formatReais } from '../../shared/money.ts';
import type { ManagementSection } from '../events/management.ts';
import { loadDashboard } from './dashboard.ts';

// Sem rota própria: o painel é uma seção da gestão, e a guarda de dono é a da página.
const section: ManagementSection = {
  id: 'painel',
  order: 10,
  async render({ event, db }) {
    const numbers = await loadDashboard(db, event);
    const rows: [label: string, value: number | string][] = [
      ['Confirmados', numbers.confirmed],
      ['Pendentes', numbers.pending],
      ['Check-ins', numbers.checkedIn],
      ['Vagas disponíveis', numbers.availableSeats],
      ['Receita', formatReais(numbers.revenueCents)],
      ['Estornados', numbers.refunded],
    ];
    return html`<h2>Painel</h2>
      <table><tbody>${rows.map(
        ([label, value]) => html`<tr><th>${label}</th><td>${value}</td></tr>`,
      )}</tbody></table>`;
  },
};

export function registerDashboardSection(pages: FastifyInstance): void {
  pages.managementSections.push(section);
}
