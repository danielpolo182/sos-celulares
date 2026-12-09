# SOS Bancada (aplicativo Android)

Casca que abre a tela `/bancada` do OctaOS (abas Pronto e Entregar) em tela cheia, com a tela do aparelho sempre ligada. As abas e as regras ficam no sistema (`src/app/bancada/`); este aplicativo só precisa ser refeito se a casca mudar.

## O que a casca faz

- Abre `https://www.octaos.com.br/bancada` num navegador embutido (WebView).
- Mantém a tela ligada enquanto estiver na frente (`FLAG_KEEP_SCREEN_ON`).
- Só mostra `/bancada` e `/login` do sistema; outra tela do sistema volta para a bancada e outro site não abre (`Regras.destino`).
- Recarrega a página uma vez por dia, com o aparelho parado há 10 minutos, para receber as mudanças do sistema.
- Sem internet, mostra "Sem conexão" e tenta de novo a cada 15 segundos.
- O botão voltar não fecha o aplicativo.
- Única permissão: internet. Não guarda senha, chave nem token; o login é feito na tela do sistema e fica nos cookies do aplicativo.

## Montar

```powershell
powershell -ExecutionPolicy Bypass -File android-bancada\montar.ps1
```

Saída: `android-bancada\saida\SOS-Bancada.apk`. Para um APK que vai ser instalado por cima de outro, aumente a versão: `-Codigo 2 -Nome '1.1'`.

Precisa de:

- Kit do Android em `%LOCALAPPDATA%\Android\Sdk` (build-tools 34.0.0 e platform android-34).
- JDK 17 em `%LOCALAPPDATA%\Android\jdk-17` (Temurin portátil, de adoptium.net).
- Pasta `Documents\SOS IA`, onde ficam a chave de assinatura (`sos-bancada.keystore`) e a senha dela (`sos-bancada-senha.txt`). O script cria as duas na primeira vez. **Guarde cópia das duas:** sem a mesma chave, o Android recusa atualizar o aplicativo e é preciso desinstalar antes.

## Conferir as regras

O `montar.ps1` roda `teste/ConferirRegras.java` antes de montar e para se alguma regra falhar.

## Instalar

Passe o `SOS-Bancada.apk` para o celular e toque nele. O Android pede para permitir a instalação de fonte desconhecida e pode mostrar aviso do Play Protect. Depois: abrir, fazer login, deixar no carregador.
