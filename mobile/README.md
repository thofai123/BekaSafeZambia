# BEKA mobile

The Expo and React Native client uses the same API as the web app for reports, emergency alerts, contacts and cases.

1. From the project root run `npm run install:mobile`.
2. Set `expo.extra.apiUrl` in `mobile/app.json` to an API address reachable from the phone. The committed value is the live API, `https://app.safe4all.online/api`. From the repository root, `./set-tunnel.sh` sets it and checks `/health`: run it with no address before a release build, or with a `https://….trycloudflare.com` address to test against your local backend (do not commit that change). On a physical phone, localhost points to the phone itself.
3. Run `npm run dev:mobile` from the root. Use a native build to test background location and push notifications.

From `mobile/`, use `npx expo export --platform android --platform ios` to check both JavaScript bundles. For signed builds, install EAS CLI, sign in to the project owner's Expo account and check `expo.extra.eas.projectId` and signing credentials. Run `npm run build:apk` for Android testing, or `npm run build:android` and `npm run build:ios` for production packages. Configure push credentials for each platform before testing delivery.

See the [store submission notes](../docs/STORE-SUBMISSION.md) before publishing.
