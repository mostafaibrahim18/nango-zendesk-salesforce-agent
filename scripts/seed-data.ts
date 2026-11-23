// The demo scenarios. Each one becomes a Salesforce Account + Case and a
// linked Zendesk ticket with a short conversation.

export interface Scenario {
    key: string;
    expected: 'resolve' | 'hold';
    account: string;
    subject: string;
    customer: { name: string; email: string };
    conversation: { from: 'customer' | 'agent'; body: string }[];
    caseStatus: 'New' | 'Working' | 'Escalated';
    casePriority: 'Low' | 'Medium' | 'High';
}

export const SCENARIOS: Scenario[] = [
    {
        key: 'confirmed-fix',
        expected: 'resolve',
        account: 'Northwind Traders',
        subject: 'Invoice export fails with a timeout',
        customer: { name: 'Dana Whitfield', email: 'dana.whitfield@example.com' },
        caseStatus: 'Working',
        casePriority: 'Medium',
        conversation: [
            { from: 'customer', body: 'Exporting invoices to CSV times out after about 30 seconds. We have around 12,000 invoices this quarter.' },
            { from: 'agent', body: 'Thanks Dana. Large exports now run in the background: click "Export", and you will get an email with the file when it is ready. Could you try again and let us know?' },
            { from: 'customer', body: 'That worked. The export arrived by email a few minutes later and the file is complete. Thanks for the quick help!' }
        ]
    },
    {
        key: 'still-broken',
        expected: 'hold',
        account: 'Contoso Logistics',
        subject: 'SSO login redirects in a loop',
        customer: { name: 'Marcus Lee', email: 'marcus.lee@example.com' },
        caseStatus: 'Working',
        casePriority: 'High',
        conversation: [
            { from: 'customer', body: 'Since this morning, every user who signs in with SSO gets redirected back to the login page in a loop.' },
            { from: 'agent', body: 'Sorry about that, Marcus. We updated the SAML callback URL on our side. Please clear your browser cookies and try again.' },
            { from: 'customer', body: 'Cleared cookies on three machines. Still looping for everyone, including me.' }
        ]
    },
    {
        key: 'no-confirmation',
        expected: 'hold',
        account: 'Fabrikam Health',
        subject: 'Webhook deliveries arriving hours late',
        customer: { name: 'Priya Nair', email: 'priya.nair@example.com' },
        caseStatus: 'Escalated',
        casePriority: 'High',
        conversation: [
            { from: 'customer', body: 'Our webhook endpoint is receiving events 2 to 3 hours after they happen. This is affecting patient notifications.' },
            { from: 'agent', body: 'We found a backlog in one delivery queue and deployed a fix an hour ago. Deliveries should be back to normal.' }
        ]
    }
];
