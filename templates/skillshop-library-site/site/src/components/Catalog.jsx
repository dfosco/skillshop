import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Input } from '@base-ui/react/input';
import { Button } from '@base-ui/react/button';
import { searchSkills } from '../lib/search.mjs';

export default function Catalog({ skills, base }) {
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('relevance');
  const inputRef = useRef(null);
  const tags = useMemo(() => [...new Set(skills.flatMap(s => s.tags))].sort(), [skills]);
  const results = useMemo(() => searchSkills(skills, query, tag, sort), [skills, query, tag, sort]);

  useEffect(() => {
    const initial = new URLSearchParams(location.search);
    setQuery(initial.get('q') || '');
    setTag(initial.get('tag') || '');
    function onKey(event) {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    function onPop() {
      const params = new URLSearchParams(location.search);
      setQuery(params.get('q') || '');
      setTag(params.get('tag') || '');
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('popstate', onPop); };
  }, []);

  function update(nextQuery, nextTag) {
    setQuery(nextQuery);
    setTag(nextTag);
    const url = new URL(location.href);
    for (const [key, value] of [['q', nextQuery], ['tag', nextTag]]) {
      if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
    }
    history.replaceState(null, '', url);
  }

  return <section aria-label="Skill catalog" className="pb-8">
    <div className="flex items-baseline justify-between gap-3 mb-4">
      <h2 className="text-xl font-semibold tracking-tight">Browse skills</h2>
      <span className="text-sm text-muted">{skills.length} {skills.length === 1 ? 'skill' : 'skills'}</span>
    </div>
    <div className="flex flex-col sm:flex-row gap-3">
      <div className="flex flex-1 items-center gap-3 border border-line rounded-xl bg-panel px-4 focus-within:border-accent">
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-muted shrink-0"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
        <Input ref={inputRef} aria-label="Search skills" placeholder="Search names, descriptions, and skill content…" value={query} onValueChange={value => update(value, tag)} onKeyDown={event => { if (event.key === 'Escape') update('', tag); }} className="min-w-0 flex-1 bg-transparent py-4 outline-none focus-visible:outline-none placeholder:text-muted" />
        {query ? <Button aria-label="Clear search" onClick={() => update('', tag)} className="text-muted hover:text-ink text-sm py-2">Clear</Button> : <kbd aria-hidden="true" className="hidden sm:inline border border-line rounded px-2 py-0.5 text-xs text-muted">/</kbd>}
      </div>
      {tags.length > 0 && <select aria-label="Filter by tag" value={tag} onChange={event => update(query, event.target.value)} className="border border-line rounded-xl bg-panel px-4 py-3 text-sm"><option value="">All tags</option>{tags.map(t => <option key={t} value={t}>{t}</option>)}</select>}
      <select aria-label="Sort skills" value={sort} onChange={event => setSort(event.target.value)} className="border border-line rounded-xl bg-panel px-4 py-3 text-sm"><option value="relevance">Best match</option><option value="name">Name A–Z</option><option value="name-desc">Name Z–A</option></select>
    </div>
    <div className="flex items-center justify-between px-1 py-4 text-sm text-muted">
      <span role="status" aria-live="polite">{query || tag ? `${results.length} of ${skills.length} skills` : 'All skills'}</span>
      <span className="hidden sm:inline">Skill documentation <span aria-hidden="true">↗</span></span>
    </div>
    <div className="overflow-hidden rounded-xl border border-line bg-panel">
      {results.length ? <ul className="divide-y divide-line">{results.map(skill => <li key={skill.name}>
        <a className="group flex gap-4 items-start px-5 py-5 sm:items-center hover:bg-tint transition-colors no-underline" href={`${base}skills/${encodeURIComponent(skill.name)}/`}>
          <span className="grid place-items-center rounded-lg border border-line bg-paper text-accent w-11 h-11 shrink-0 font-mono text-lg" aria-hidden="true">⌘</span>
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-base break-words group-hover:text-accent">{skill.name}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted break-words">{skill.description}</p>
            {!!skill.tags.length && <div className="flex flex-wrap gap-2 mt-2">{skill.tags.map((t, i) => <span key={i} className="text-xs text-accent bg-tint rounded px-2 py-1">{t}</span>)}</div>}
          </div>
          {skill.version && <span className="hidden sm:block text-xs font-mono text-muted">{skill.version}</span>}
          <span aria-hidden="true" className="text-muted group-hover:text-accent">→</span>
        </a>
      </li>)}</ul> : <div className="p-12 text-center"><h3 className="font-semibold text-lg">{skills.length ? 'No matching skills' : 'No skills yet'}</h3><p className="text-muted mt-2 text-sm">{skills.length ? 'Try another search or clear the filters.' : 'Add a SKILL.md to your library to populate this catalog.'}</p>{skills.length > 0 && <Button onClick={() => update('', '')} className="mt-4 border border-line bg-paper rounded-lg px-4 py-2 text-sm">Clear filters</Button>}</div>}
    </div>
  </section>;
}
