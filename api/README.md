<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

### VOX Egypt alerts

Every signed-in user can add private alerts in Settings → Helpers. Enter part of the movie title as listed on the English VOX Egypt site, choose a cinema and show date, then leave “Any time that day” selected or choose an exact time or an inclusive same-day range in Cairo time.

Production startup applies the Prisma migration. Keep the API running with Web Push configured (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` or `WEB_ORIGIN`) and allow outbound HTTPS to `egy.voxcinemas.com`. The API restores VOX timers once at startup and reschedules them after create, delete, delivery and push-subscription changes. Eligible VOX alerts are checked every two minutes and share each cinema/date lookup across users in that process. Idle processes do not poll VOX. Timers live in one API process, so run a single API replica for these in-process schedules. A matching booking link triggers one notification per alert. Tapping the personalized notification opens the VOX schedule for the chosen cinema and day. The same link is available in Helpers. VOX can change availability before checkout.

If alerts stop matching, compare the live schedule with the selectors and cinema names in `src/push/vox.ts`. Run `npm test -- vox.spec` for the parser and delivery tests.

### Daily Helper

Settings → Daily Helper lists Movie Tools plus subscription reminders, expiry reminders, currency watch and gold watch. Each signed-in user can list, create and remove only their own items. Reminders use Cairo calendar days and send once at or after 09:00 if the process catches up inside the lead window. A future first renewal date is stored and respected, so a later month is not reminded early. Currency Watch uses the keyless ExchangeRate-API open endpoint `https://open.er-api.com/v6/latest/EGP` for daily USD, EUR and SAR reference rates in EGP per unit; pages that show those rates must include `Rates By Exchange Rate API` linking to https://www.exchangerate-api.com. Gold Watch uses the existing Naharda cache for 18K, 21K and 24K in EGP per gram, and skips stale or non-positive quotes. Helper timers are restored once at startup and rescheduled after create, delete, delivery, expiry and push-subscription changes. Eligible currency and gold watches are checked every 30 minutes. Reminder work sleeps until the next due Cairo 09:00 instant, including DST. Idle processes do not poll the helper tables or call FX, gold or VOX. These timers assume a single API replica. Bill and daily-log crons stay on their existing Cairo schedules. Apply the additive Prisma migrations before enabling the new API and UI.

### Private VOX worker

Production keeps scheduling, matching, subscriptions and notifications in the US API. Set `VOX_WORKER_URL=http://vox-worker.railway.internal:8080` and reference the worker's `VOX_WORKER_TOKEN` from the API. Use a random token of at least 32 characters. The private EU West worker receives only cinema and day. It needs no public domain, database, push keys or cron. With both variables absent the API fetches VOX directly for local development.

Test with `cd vox-worker && go test ./...` from the repository root. The worker is deployed separately with `railway up vox-worker --path-as-root -e production -s vox-worker` from a directory linked to the Fin Vault project. Keep one EU West replica with serverless sleep enabled. Check deployment settings after uploading. The API waits up to 30 seconds for worker startup and lookup. Failed checks retry at the next scheduled sweep.
