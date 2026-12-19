import { describe, expect, it } from 'vitest';
import {
  buildReadingTutorMessages,
  parseTutorGloss,
  TTS_SLOT_ID,
  TUTOR_SLOT_ID,
  type LuteLiveContext,
} from '../../src-nimi/reading-tutor.js';

const sampleContext: LuteLiveContext = {
  version: '3.10.3',
  languages: [
    { id: 1, code: 'es', name: 'Spanish', rightToLeft: false, showRomanization: false },
  ],
  activeLanguage: { id: 1, code: 'es', name: 'Spanish', rightToLeft: false, showRomanization: false },
  activeBook: {
    id: 4,
    title: 'El Café de la Mañana',
    pageNum: 1,
    pageCount: 2,
    pageText: 'Buenos días, amigo. Quiero un café con leche en la biblioteca tranquila.',
  },
  existingTerm: {
    id: '12',
    text: 'buenos días',
    translation: 'good morning',
    pronunciation: 'BWEH-nos DEE-ahs',
    status: 2,
  },
  learningTerms: [
    { id: '12', text: 'buenos días', translation: 'good morning', pronunciation: '', status: 2 },
    { id: '13', text: 'biblioteca', translation: 'library', pronunciation: '', status: 1 },
  ],
};

describe('Nimi AI Reading Tutor Helpers', () => {
  it('declares expected slot IDs matching nimi.app.yaml', () => {
    expect(TUTOR_SLOT_ID).toBe('tutor');
    expect(TTS_SLOT_ID).toBe('tts');
  });

  it('builds grounded term explanation messages from live LUTE SQLite context', () => {
    const messages = buildReadingTutorMessages({
      mode: 'explain_term',
      termText: 'buenos días',
      sentence: 'Buenos días, amigo.',
      context: sampleContext,
    });

    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe('system');
    expect(messages[0]?.text).toContain('Spanish');
    expect(messages[0]?.text).toContain('Translation:');
    expect(messages[1]?.role).toBe('user');
    expect(messages[1]?.text).toContain('El Café de la Mañana (Page 1)');
    expect(messages[1]?.text).toContain('Selected Term: buenos días');
    expect(messages[1]?.text).toContain('Existing Saved Gloss in LUTE: good morning');
    expect(messages[1]?.text).toContain('Buenos días, amigo.');
  });

  it('parses structured AI gloss lines cleanly for saving back to lute.db', () => {
    const parsed = parseTutorGloss(
      [
        '**Translation:** good morning; hello (morning greeting)',
        'Pronunciation: /BWEH-nos DEE-ahs/',
        'Parent: día',
        'Etymology & Grammar: Masculine plural adjective + plural noun used idiomatically as a greeting.',
      ].join('\n'),
      'buenos días',
    );

    expect(parsed.translation).toBe('good morning; hello (morning greeting)');
    expect(parsed.pronunciation).toBe('BWEH-nos DEE-ahs');
    expect(parsed.parent).toBe('día');
    expect(parsed.explanation).toContain('idiomatically');
  });
});
