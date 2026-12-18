import { Download, FileSpreadsheet, FileText, Trash2, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  exportStateToJson,
  exportTermsToAnkiTsv,
  exportTermsToCsv,
  parseBackupJson,
  triggerTextDownload,
} from '../lute/export';
import { LANGUAGES, LANGUAGES_BY_ID, getLanguageById } from '../lute/starterData';
import { TERM_STATUS_LIST } from '../lute/types';
import type { Book, LuteStoreState, Term, TermStatus } from '../lute/types';

export interface VocabularyViewProps {
  readonly state: LuteStoreState;
  readonly activeLanguageId: string;
  readonly onUpdateTermStatus: (termId: string, status: TermStatus) => void;
  readonly onDeleteTerm: (termId: string) => void;
  readonly onImportBackup: (data: { books: Book[]; terms: Record<string, Term> }) => void;
}

export function VocabularyView({
  state,
  activeLanguageId,
  onUpdateTermStatus,
  onDeleteTerm,
  onImportBackup,
}: VocabularyViewProps) {
  const [langFilter, setLangFilter] = useState<string>(activeLanguageId);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const allTerms = useMemo(() => Object.values(state.terms), [state.terms]);

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase();
    return allTerms
      .filter((term) => {
        if (langFilter !== 'all' && term.languageId !== langFilter) return false;
        if (statusFilter === 'learning' && ![1, 2, 3, 4].includes(term.status)) return false;
        if (statusFilter === 'known' && ![5, 99].includes(term.status)) return false;
        if (
          statusFilter !== 'all' &&
          statusFilter !== 'learning' &&
          statusFilter !== 'known' &&
          String(term.status) !== statusFilter
        ) {
          return false;
        }
        if (q) {
          const haystack = `${term.text} ${term.translation} ${term.parent} ${term.tags.join(' ')} ${term.notes}`.toLocaleLowerCase();
          return haystack.includes(q);
        }
        return true;
      })
      .sort((a, b) => a.status - b.status || a.text.localeCompare(b.text));
  }, [allTerms, langFilter, statusFilter, searchQuery]);

  const handleExportAnki = () => {
    const content = exportTermsToAnkiTsv(filteredTerms);
    triggerTextDownload(`lute-anki-${langFilter}.tsv`, content, 'text/tab-separated-values;charset=utf-8');
    setNotice({ kind: 'success', text: `Exported ${filteredTerms.length} terms to Anki TSV.` });
  };

  const handleExportCsv = () => {
    const content = exportTermsToCsv(filteredTerms, LANGUAGES_BY_ID);
    triggerTextDownload(`lute-vocab-${langFilter}.csv`, content, 'text/csv;charset=utf-8');
    setNotice({ kind: 'success', text: `Exported ${filteredTerms.length} terms to CSV.` });
  };

  const handleExportJson = () => {
    const content = exportStateToJson(state);
    triggerTextDownload('lute-v3-backup.json', content, 'application/json;charset=utf-8');
    setNotice({
      kind: 'success',
      text: `Exported full JSON backup (${state.books.length} books, ${allTerms.length} terms).`,
    });
  };

  const handleImportJson = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const raw = typeof reader.result === 'string' ? reader.result : '';
        const parsed = parseBackupJson(raw);
        onImportBackup(parsed);
        setNotice({
          kind: 'success',
          text: `Imported ${parsed.books.length} books and ${Object.keys(parsed.terms).length} terms.`,
        });
      } catch (err) {
        setNotice({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Failed to parse JSON backup.',
        });
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  return (
    <section data-testid="lute-vocab-view" aria-label="Vocabulary Deck">
      <div className="lute-section-header">
        <div>
          <h1 className="lute-section-title">Vocabulary Deck</h1>
          <div className="lute-book-meta">
            <span>
              Showing {filteredTerms.length} of {allTerms.length} tracked terms
            </span>
          </div>
        </div>
      </div>

      <div className="lute-vocab-toolbar">
        <div className="lute-vocab-filters">
          <input
            type="search"
            aria-label="Search vocabulary"
            data-testid="lute-vocab-search"
            className="lute-input"
            style={{ width: '220px' }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search term, gloss, tag..."
          />
          <select
            aria-label="Filter by language"
            className="lute-select"
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
          >
            <option value="all">All Languages</option>
            {LANGUAGES.map((lang) => (
              <option key={lang.id} value={lang.id}>
                {lang.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by mastery status"
            className="lute-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            <option value="learning">Learning (1–4)</option>
            <option value="1">1 — New</option>
            <option value="2">2 — Familiar</option>
            <option value="3">3 — Learning</option>
            <option value="4">4 — Almost Known</option>
            <option value="known">5 / Known</option>
            <option value="98">Ignored</option>
          </select>
        </div>

        <div className="lute-vocab-exports">
          <button
            type="button"
            data-testid="lute-export-anki-btn"
            className="lute-btn lute-btn-sm"
            onClick={handleExportAnki}
          >
            <FileText size={14} />
            <span>Export Anki TSV</span>
          </button>
          <button
            type="button"
            data-testid="lute-export-csv-btn"
            className="lute-btn lute-btn-sm"
            onClick={handleExportCsv}
          >
            <FileSpreadsheet size={14} />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            data-testid="lute-export-json-btn"
            className="lute-btn lute-btn-sm"
            onClick={handleExportJson}
          >
            <Download size={14} />
            <span>Backup JSON</span>
          </button>
          <label className="lute-btn lute-btn-sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} />
            <span>Import JSON</span>
            <input
              type="file"
              data-testid="lute-import-json-input"
              accept=".json,application/json"
              onChange={handleImportJson}
              hidden
            />
          </label>
        </div>
      </div>

      {notice && (
        <div
          className={`lute-notice ${notice.kind === 'error' ? 'is-error' : 'is-success'}`}
          style={{ marginBottom: '0.9rem' }}
        >
          {notice.text}
        </div>
      )}

      <div className="lute-table-wrap">
        <table className="lute-table">
          <thead>
            <tr>
              <th>Term</th>
              <th>Language</th>
              <th>Status</th>
              <th>Translation</th>
              <th>Pronunciation</th>
              <th>Parent</th>
              <th>Tags</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {filteredTerms.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '1.8rem', color: 'var(--lute-ink-muted)' }}>
                  No tracked terms match the current filter.
                </td>
              </tr>
            ) : (
              filteredTerms.map((term) => {
                const lang = getLanguageById(term.languageId);
                return (
                  <tr key={term.id}>
                    <td>
                      <span className={`lute-token status-${term.status}`} style={{ cursor: 'default' }}>
                        {term.text}
                      </span>
                    </td>
                    <td>{lang.name}</td>
                    <td>
                      <select
                        aria-label={`Status for ${term.text}`}
                        className="lute-select"
                        value={term.status}
                        onChange={(e) => onUpdateTermStatus(term.id, Number(e.target.value) as TermStatus)}
                      >
                        {TERM_STATUS_LIST.filter((s) => s.status !== 0).map((s) => (
                          <option key={s.status} value={s.status}>
                            {s.shortLabel} — {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{term.translation || <span style={{ color: 'var(--lute-ink-subtle)' }}>—</span>}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                      {term.pronunciation || '—'}
                    </td>
                    <td>{term.parent || '—'}</td>
                    <td>
                      {term.tags.length > 0 ? (
                        <div className="lute-chip-list">
                          {term.tags.map((tag) => (
                            <span key={tag} className="lute-chip">
                              {tag}
                            </span>
                          ))}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="lute-btn lute-btn-sm lute-btn-danger"
                        onClick={() => onDeleteTerm(term.id)}
                        aria-label={`Delete ${term.text}`}
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
