// Held-out scenarios (not used for development tuning).
const M = 60000;
const S = (url, title, desc = '', off = 0) => ({ url, title, description: desc, timeOffset: off });
const scenarios = [];
function add(name, rows, detours = [], expectedGroupCount = null) {
  scenarios.push({ name, rows, detours, expectedGroupCount });
}
add('travel-planning', [
  S('https://www.google.com/search?q=paris+itinerary', 'paris itinerary search', 'search', 0),
  S('https://tripadvisor.com/paris', 'Paris attractions', 'things to do', M*2),
  S('https://booking.com/paris-hotels', 'Paris hotels', 'lodging', M*5),
  S('https://seat61.com/eurostar', 'Eurostar tickets', 'transport', M*8),
  S('https://en.wikipedia.org/wiki/Paris', 'Paris Wikipedia', 'distraction', M*30),
], ['Paris Wikipedia'], null);
add('debugging-react', [
  S('https://react.dev/learn', 'React learn', 'docs', 0),
  S('https://react.dev/reference', 'React reference', 'api', M*3),
  S('https://stackoverflow.com/q/react-hooks', 'React hooks question', 'q&a', M*6),
  S('https://en.wikipedia.org/wiki/React', 'React Wikipedia', 'distraction', M*30),
], ['React Wikipedia'], null);
// Additional held-out scenarios
const topics = ['Cooking','Gardening','Finance','Fitness','Travel','Docker','Python','React'];
for (let i = 0; i < 10; i++) {
  const t = topics[i % topics.length];
  add('heldout-' + t.toLowerCase() + '-' + i, [
    S('https://' + t.toLowerCase() + '.example.com/a', t + ' source A', 'research', 0),
    S('https://' + t.toLowerCase() + '.example.com/b', t + ' source B', 'research', M*3),
    S('https://en.wikipedia.org/wiki/' + t, t + ' Wikipedia', 'distraction', M*30),
  ], [t + ' Wikipedia'], 1);
}
export default scenarios;