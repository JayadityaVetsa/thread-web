// Held-out scenarios (not used for development tuning). Frozen labels.
const M = 60000;
const S = (url, title, desc = '', off = 0, detour = false) => ({ url, title, description: desc, timeOffset: off, expectedGroup: detour ? null : 'heldout', detour });
const scenarios = [];
function add(name, rows, detours = [], expectedGroupCount = null) {
  scenarios.push({ name, rows, detours, expectedGroupCount });
}

add('travel-planning', [
  S('https://www.google.com/search?q=paris+itinerary', 'paris itinerary search', 'search', 0),
  S('https://tripadvisor.com/paris', 'Paris attractions', 'things to do', M*2),
  S('https://booking.com/paris-hotels', 'Paris hotels', 'lodging', M*5),
  S('https://seat61.com/eurostar', 'Eurostar tickets', 'transport', M*8),
  S('https://en.wikipedia.org/wiki/Paris', 'Paris Wikipedia', 'distraction', M*30, true),
], ['Paris Wikipedia'], null);

add('debugging-react', [
  S('https://react.dev/learn', 'React learn', 'docs', 0),
  S('https://react.dev/reference', 'React reference', 'api', M*3),
  S('https://stackoverflow.com/q/react-hooks', 'React hooks question', 'q&a', M*6),
  S('https://en.wikipedia.org/wiki/React', 'React Wikipedia', 'distraction', M*30, true),
], ['React Wikipedia'], null);

const topics = ['Cooking','Gardening','Finance','Fitness','Travel','Docker','Python','React','Music','Photography','Astronomy','History','Chemistry','Biology','Geology','Economics','Psychology','Sociology','Linguistics','Philosophy','Architecture','Mathematics','Physics','Engineering','Medicine'];
for (let i = 0; i < 23; i++) {
  const t = topics[i % topics.length];
  add('heldout-' + t.toLowerCase() + '-' + i, [
    S('https://example.com/' + t.toLowerCase() + '/a', t + ' source A', 'research', 0),
    S('https://example.com/' + t.toLowerCase() + '/b', t + ' source B', 'research', M*3),
    S('https://en.wikipedia.org/wiki/' + t, t + ' Wikipedia', 'distraction', M*30, true),
  ], [t + ' Wikipedia'], 1);
}

export default scenarios;