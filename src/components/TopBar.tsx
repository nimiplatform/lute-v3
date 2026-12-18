import { BookOpen, Library, ListChecks, Moon, Sparkles, Sun } from 'lucide-react';
import { LANGUAGES } from '../lute/starterData';
import type { LuteTheme, LuteView } from '../lute/types';

export interface TopBarProps {
  readonly activeView: LuteView;
  readonly onChangeView: (view: LuteView) => void;
  readonly activeLanguageId: string;
  readonly onChangeLanguage: (languageId: string) => void;
  readonly theme: LuteTheme;
  readonly onToggleTheme: () => void;
  readonly fontSize: number;
  readonly onAdjustFontSize: (delta: number) => void;
  readonly onOpenAiCoach: () => void;
}

export function TopBar({
  activeView,
  onChangeView,
  activeLanguageId,
  onChangeLanguage,
  theme,
  onToggleTheme,
  fontSize,
  onAdjustFontSize,
  onOpenAiCoach,
}: TopBarProps) {
  return (
    <header className="lute-topbar">
      <div className="lute-topbar-left">
        <div className="lute-brand">
          <img src="./lute-logo.png" alt="" className="lute-brand-logo" />
          <span className="lute-brand-title">LUTE v3</span>
        </div>

        <nav className="lute-nav" aria-label="Primary navigation">
          <button
            type="button"
            data-testid="lute-nav-reader"
            className={`lute-nav-btn ${activeView === 'reader' ? 'is-active' : ''}`}
            onClick={() => onChangeView('reader')}
          >
            <BookOpen size={15} />
            <span>Reader</span>
          </button>
          <button
            type="button"
            data-testid="lute-nav-library"
            className={`lute-nav-btn ${activeView === 'library' ? 'is-active' : ''}`}
            onClick={() => onChangeView('library')}
          >
            <Library size={15} />
            <span>Library</span>
          </button>
          <button
            type="button"
            data-testid="lute-nav-vocab"
            className={`lute-nav-btn ${activeView === 'vocab' ? 'is-active' : ''}`}
            onClick={() => onChangeView('vocab')}
          >
            <ListChecks size={15} />
            <span>Vocabulary</span>
          </button>
        </nav>
      </div>

      <div className="lute-topbar-right">
        <select
          aria-label="Active language"
          data-testid="lute-lang-select"
          className="lute-select"
          value={activeLanguageId}
          onChange={(e) => onChangeLanguage(e.target.value)}
        >
          {LANGUAGES.map((lang) => (
            <option key={lang.id} value={lang.id}>
              {lang.name} ({lang.nativeName})
            </option>
          ))}
        </select>

        <div className="lute-icon-group" role="group" aria-label="Reading display options">
          <button
            type="button"
            className="lute-icon-btn"
            onClick={() => onAdjustFontSize(-1)}
            disabled={fontSize <= 15}
            title="Decrease font size"
            aria-label="Decrease font size"
          >
            A-
          </button>
          <button
            type="button"
            className="lute-icon-btn"
            onClick={() => onAdjustFontSize(1)}
            disabled={fontSize >= 26}
            title="Increase font size"
            aria-label="Increase font size"
          >
            A+
          </button>
          <button
            type="button"
            className="lute-icon-btn"
            onClick={onToggleTheme}
            title={theme === 'paper' ? 'Switch to Night reading theme' : 'Switch to Paper reading theme'}
            aria-label={theme === 'paper' ? 'Switch to Night reading theme' : 'Switch to Paper reading theme'}
          >
            {theme === 'paper' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </div>

        <button
          type="button"
          data-testid="nimi-lute-ai-btn"
          className="lute-btn lute-btn-soft"
          onClick={onOpenAiCoach}
        >
          <Sparkles size={15} />
          <span>AI Reading Coach</span>
        </button>
      </div>
    </header>
  );
}
