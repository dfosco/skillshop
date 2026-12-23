import path from 'node:path';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import { sourceUrl } from './library.mjs';

export function renderSkill(skill, info) {
  return sanitizeHtml(marked.parse(skill.body, { gfm: true }), {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'h1', 'h2', 'del', 'details', 'summary'],
    allowedAttributes: { a: ['href', 'title'], code: ['class'], th: ['align'], td: ['align'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href || '';
        if (href && !href.startsWith('#') && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) {
          const [file, fragment] = href.split('#');
          const target = path.posix.normalize(path.posix.join(path.posix.dirname(skill.relativePath), file));
          attribs.href = info.url && !target.startsWith('../') ? sourceUrl(info, target) + (fragment ? '#' + fragment : '') : '';
        }
        return { tagName, attribs };
      }
    }
  });
}
