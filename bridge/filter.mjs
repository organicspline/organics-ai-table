// Filter of the agent list. The Mac keeps it, the board only reports keys. It only changes what is shown.
const MAX_TEXT = 16;
const plain = (text) => text.normalize("NFD").toLowerCase().replaceAll("\u00df", "ss").replace(/[^a-z0-9]/g, "");

export function createFilter({ hosts, isOpen }) {
  const projects = []; // number for the board = place + 1
  let device, text, project; // project: undefined without a choice, null for "no project"
  const reset = () => ((device = 0), (text = ""), (project = undefined));
  reset();
  const chosen = () => project !== undefined;
  return {
    reset,
    // Returns true when the display changes.
    fromBoard(line) {
      if (!isOpen()) return false;
      if (line === "@all") return reset(), true;
      const [, key] = /^@key ([a-z<])$/.exec(line) ?? [];
      if (key) {
        if (key === "<") text = chosen() ? "" : text.slice(0, -1);
        else text = ((chosen() ? "" : text) + key).slice(0, MAX_TEXT);
        project = undefined;
        return true;
      }
      const [, word, digits] = /^@(device|project) (\d{1,6})$/.exec(line) ?? [];
      const n = Number(digits);
      if (word === "device" && n <= hosts.length) return (device = n), true;
      if (word === "project" && n > 0 && n <= projects.length) return (project = projects[n - 1]), (text = ""), true;
      return false;
    },
    // Filters the rows. names: projects that fit device and text, in the order of the rows.
    // nameOf turns a title into the words on the display. The choice keeps the title, so it survives a change of language.
    apply(rows, titleOf, nameOf) {
      const near = rows.filter((r) => (!device || r.host === hosts[device - 1]) && plain(nameOf(titleOf(r))).includes(text));
      const names = [...new Set(near.map(titleOf))].slice(0, 6);
      for (const name of names) if (!projects.includes(name)) projects.push(name);
      return {
        rows: !chosen() ? near : near.filter((r) => titleOf(r) === project),
        view: { device, text, project: chosen() ? nameOf(project) : "", devices: hosts.map((h) => h.device), names: names.map(nameOf), numbers: names.map((n) => projects.indexOf(n) + 1) },
      };
    },
  };
}
