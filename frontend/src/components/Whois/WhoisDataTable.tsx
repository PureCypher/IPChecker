interface WhoisDataTableProps {
  data: Record<string, string | string[]>;
}

const IMPORTANT_KEYS = [
  'registrar', 'registrarName', 'Registrar',
  'registrantOrganization', 'registrantName', 'OrgName', 'orgName',
  'creationDate', 'createdDate', 'RegDate',
  'expirationDate', 'registrarRegistrationExpirationDate', 'ExpiryDate',
  'updatedDate', 'Updated Date',
  'nameServer', 'Name Server',
  'domainStatus', 'Status',
  'registrantCountry', 'Country',
];

function prioritizeEntries(data: Record<string, string | string[]>): [string, string | string[]][] {
  return Object.entries(data).sort(([a], [b]) => {
    const aIdx = IMPORTANT_KEYS.findIndex((k) => a.toLowerCase().includes(k.toLowerCase()));
    const bIdx = IMPORTANT_KEYS.findIndex((k) => b.toLowerCase().includes(k.toLowerCase()));
    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return 0;
  });
}

export function WhoisDataTable({ data }: WhoisDataTableProps) {
  const prioritized = prioritizeEntries(data);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" role="table" aria-label="WHOIS data">
        <tbody>
          {prioritized.map(([key, value]) => (
            <tr key={key} className="border-b border-border last:border-b-0">
              <td className="py-2 pr-6 font-mono text-xs uppercase tracking-wider text-scan whitespace-nowrap align-top">
                {key}
              </td>
              <td className="py-2 font-mono text-sm text-text break-all">
                {Array.isArray(value) ? value.join(', ') : String(value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
