import { RELEASES } from '../lib/changelog';
import { longDate } from '../lib/format';

const Changes = ({ title, items }: { title: string; items: string[] }) =>
  items.length > 0 && <><h3>{title}</h3><ul>{items.map((item) => <li key={item}>{item}</li>)}</ul></>;

export const WhatsNewPage = () => (
  <div className="page sheet settings news">
    <h1>What's new</h1>
    {RELEASES.map(({ version, date, added, fixed }) => (
      <section key={version} aria-label={`Version ${version}`}>
        <h2>{version} <small>{longDate(date)}</small></h2>
        <Changes title="New" items={added} />
        <Changes title="Fixed" items={fixed} />
      </section>
    ))}
  </div>
);
