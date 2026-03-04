# FixMatch Prototype

A quick web-app prototype for property issue matching:

- Property users post an issue (plumber/electrician/general)
- Only approved contractors can accept jobs
- **First contractor to accept wins** (hard lock)
- In-app alerts notify both sides of a successful match
- Subscription/payments intentionally deferred for prototype stage

## Run locally

```bash
cd propmatch-prototype
npm install
npm run dev
```

Open: `http://localhost:3080`

## Demo users

### Property users
- Sarah Tenant
- Liam Landlord

### Approved contractors
- QuickFlow Plumbing (plumber)
- BrightSpark Electrical (electrician)

(Unapproved contractor exists in seed data to validate approval logic.)

## Prototype scope

Implemented:
- Job posting
- Trade-specific contractor feed
- Accept flow with first-wins locking
- In-app match alerts

Deferred (next phase):
- Authentication
- Stripe subscriptions
- Real notifications (email/SMS/push)
- Multi-region filtering and maps
- Contractor SLAs/reviews/dispute handling
