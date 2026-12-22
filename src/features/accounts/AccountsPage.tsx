import { AccountsWorkspace } from './AccountsWorkspace';

export function AccountsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
          Accounts &amp; Ledgers
        </h1>
        <p className="text-base text-muted-foreground">
          Chart of Accounts, double-entry vouchers, 3-way match vendor bills, bank reconciliation, and Trial Balance.
        </p>
      </div>
      <AccountsWorkspace />
    </div>
  );
}
