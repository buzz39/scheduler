# Deployment

The app runs on AWS Amplify: the web app and its backend (database, sign-in, data API) come from the
Amplify app, media lives in S3, and the publisher is a Lambda function.

## 1. Prerequisites

- An AWS account and a recent AWS CLI with the `amplifygen3` commands, signed in (`aws login`).
- Node.js 24 and `npm ci`.

## 2. Create the app and deploy

The app is named `scheduler` and its settings are in `amplify.jsonc`. Each deployment builds the web
app, applies `migrations/` and configures sign-in.

```bash
aws amplifygen3 deploy --env preview
```

## 3. Storage, secrets and publisher

With the environment's URL from the deployment:

```bash
node scripts/setup-aws.mjs --env preview --app-url https://<environment-url>
```

It creates the media bucket and connects it, generates the token encryption key and the wake-up
secret, deploys the publisher (`functions/template.yaml`) and sets the app's variables. It is safe to
run again. Then deploy the app once more so it reads the variables:

```bash
aws amplifygen3 deploy --env preview
```

## 4. LinkedIn and Facebook apps

Register these redirect URLs in the provider's developer console:

- `https://<environment-url>/api/linkedin/callback`
- `https://<environment-url>/api/facebook/callback`

Then run step 3 again with `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `FACEBOOK_APP_ID` and
`FACEBOOK_APP_SECRET` set in your shell, and redeploy. See
[LINKEDIN_APPROVAL.md](LINKEDIN_APPROVAL.md) and [FACEBOOK_SETUP.md](FACEBOOK_SETUP.md).

## 5. Check it

- `/setup` lists what the deployment has and what is missing.
- Sign up, confirm the email, connect an account and schedule a post a few minutes ahead.
- Publisher logs: CloudWatch log group `/aws/lambda/linkflow-preview-publisher`.

## Production

Repeat with `--env production`. Production has its own database, users, bucket, secrets and
publisher.

## Limits to know

- Sign-in emails come from Amplify's shared sender, which allows about 100 a day. Set up your own
  sender before opening sign-ups.
- On the free plan the database has a monthly compute allowance and the backend pauses after a week
  without use (`aws amplifygen3 backend resume`). A paused backend publishes nothing.
- Engagement counts refresh when the publisher runs: at each due post and every six hours.
- Losing `TOKEN_ENCRYPTION_KEY` means every account has to be reconnected.

## Instagram Reels (optional)

1. Make the Instagram account a Business or Creator account and link it to a Facebook Page you manage.
2. In your Meta app, add the Instagram use case with `instagram_basic` and `instagram_content_publish`.
   With Facebook Login for Business, add both to the login configuration. People without a role on
   the app can only connect after Meta approves those permissions.
3. Deploy the code first, so the database migration is applied, then set the flag and redeploy:

```bash
INSTAGRAM_ENABLED=true node scripts/setup-aws.mjs --env <preview|production> --app-url https://<your-app-url>
```

4. Reconnect Facebook on the Accounts page. The Instagram account appears as its own target.

Reels are scheduled from the composer, with a video and a caption of at most 2,200 characters and
30 hashtags. The planners, the queue form and first comments do not support Instagram.

## Facebook connects but lists no Pages

If every permission was granted and your Page is selected in Meta's dialog, the Page is probably
owned by a Meta Business portfolio. Add `business_management` to the Meta app first, then set it in
the app's request, redeploy and reconnect:

```bash
aws amplifygen3 var set FACEBOOK_SCOPES "public_profile pages_show_list pages_read_engagement pages_manage_posts business_management" --env <preview|production>
```

## YouTube Shorts (optional)

1. In Google Cloud, create a project and enable **YouTube Data API v3**.
2. Configure the OAuth consent screen and add the scopes `youtube.upload` and `youtube.readonly`.
3. Create an OAuth client of type **Web application** with the redirect URI
   `https://<environment-url>/api/youtube/callback`.
4. Deploy the code, then set the credentials and redeploy:

```bash
YOUTUBE_CLIENT_ID=<id> YOUTUBE_CLIENT_SECRET=<secret> node scripts/setup-aws.mjs --env <preview|production> --app-url https://<your-app-url>
```

Limits set by Google:

- Until the API project passes YouTube's compliance audit, every upload through it stays **private**.
- While the consent screen is in **Testing**, only listed test users can connect, and the sign-in
  expires after 7 days.

Shorts are uploaded as public and **not made for kids**. Change that in YouTube Studio if a video is
aimed at children. The first line of the post becomes the title.
