# Nexus Craft

Jogo sandbox de blocos 3D para Windows e Android. As duas versões compartilham o mesmo código do jogo; a versão para PC usa Electron e a versão Android usa Capacitor.

## Requisitos

- Node.js 20 ou superior
- Para compilar no Windows: Windows 10/11
- Para compilar no Android: JDK 21 e Android SDK (plataforma 37)

## Executar durante o desenvolvimento

```powershell
npm install
npm run dev
```

## Compilar para Windows

```powershell
npm install
npm run dist
```

O instalador NSIS é gerado em `../dist-win/`.

## Compilar para Android

```powershell
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

No Windows, use `gradlew.bat assembleDebug`. O APK de depuração aparece em `android/app/build/outputs/apk/debug/app-debug.apk` e pode ser instalado por sideload. Uma versão de publicação na Play Store precisa de assinatura de release própria.

O repositório não distribui sons proprietários do Minecraft. Para usar arquivos de áudio que você tenha direito de usar, coloque-os em `public/sounds/` com os nomes referenciados em `src/game/audio.ts`. Sem esse pacote local, o jogo usa efeitos sintetizados.

## Código do jogo

O jogo é feito com React, Three.js, TypeScript e Vite. A lógica principal fica em `src/game`; a interface fica em `src/ui`. O modo multiplayer usa WebRTC via PeerJS e BroadcastChannel para abas do mesmo navegador.
