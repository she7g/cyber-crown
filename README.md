# Cyber Crown 👑

> An open-source, modular, and multi-tenant group management system for Roblox and Discord.

Cyber Crown is an advanced, self-hosted group management infrastructure built to seamlessly bridge Roblox communities and Discord servers. Designed with a modular, multi-tenant architecture, it allows administrators to host, manage, and scale multiple independent clans or groups from a single application instance, eliminating the reliance on proprietary third-party platforms.

## 🚀 Key Features

* **Multi-Tenant Architecture:** Securely manage multiple distinct clans from a single database using strict API Key authentication and dedicated Clan IDs.
* **Unified Punishment Ledger:** A synchronized cross-platform moderation system. Punishments (bans, kicks, mutes) are logged and enforced in real-time across both Discord and Roblox using Roblox Open Cloud and MessagingService.
* **Smartlog System:** An intelligent moderation workflow where critical actions require higher-ranking officer approval before taking effect, preventing rogue administrative actions.
* **Advanced Anti-Nuke Protection:** Automated rate-limiting, threshold monitoring, and immediate automatic suspension of compromised or rogue moderator accounts.
* **Real-Time Analytics & Tracking:** Seamless HttpService integration for live in-game tracking, including JobId heartbeat monitoring and automated XP/activity point distribution.
* **Hierarchical Enforcement:** Strict logic checks ensure that executors can only target users of lower ranks across both platforms.

## 🛠️ Technology Stack

Cyber Crown is built with modern, scalable technologies to ensure high performance and maintainability:

* **Backend / Discord Bot:** Node.js, Express.js, and Discord.js
* **Database:** PostgreSQL (with a multi-tenant relational schema)
* **Frontend Dashboard:** React.js (Modular UI for Clan Owners)
* **Roblox Integration:** Luau, HttpService, Open Cloud APIs, and MessagingService

## 🏗️ Project Structure

The repository is modularized into distinct services to allow easy community contributions and custom modifications:

- `/src/bot/` - Discord command structure, interactions, and event handling.
- `/src/database/` - PostgreSQL connection pools, repositories, and migration scripts.
- `/src/services/` - Core business logic, API scope validation, and cross-platform integrations.
- `/src/web/` - Express.js REST API routes and authentication middleware.
- `/roblox/` - Luau scripts for in-game HTTP communication and real-time moderation.

## 🤝 Contributing

We welcome community contributions! Whether you want to improve the Anti-Nuke heuristics, expand the React dashboard, or optimize database queries, your pull requests are appreciated. 

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## 💻 How to utilize

- Run `npm run migrate` to migrate the database then
- Run `npm run deploy` to deploy the commands then
- Run `npm run dev` to initialize the services(web, bot and connection to the database)

## 📜 License

Distributed under the MIT License. See `LICENSE` for more information.
