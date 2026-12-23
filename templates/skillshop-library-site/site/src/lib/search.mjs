const normalize = (value) => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

export function searchSkills(skills, query = '', tag = '', sort = 'name') {
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  return skills.filter(skill => !tag || skill.tags.includes(tag))
    .map(skill => {
      const fields = [skill.name, skill.description, skill.tags.join(' '), skill.author, skill.version, skill.body].map(normalize);
      let score = 0;
      for (const term of terms) {
        const points = [12, 6, 5, 3, 2, 1].reduce((sum, weight, i) => sum + (fields[i].includes(term) ? weight : 0), 0);
        if (!points) return null;
        score += points;
      }
      return { skill, score };
    }).filter(Boolean)
    .sort((a, b) => (terms.length && sort === 'relevance' ? b.score - a.score : 0) || a.skill.name.localeCompare(b.skill.name) * (sort === 'name-desc' ? -1 : 1))
    .map(({ skill }) => skill);
}
