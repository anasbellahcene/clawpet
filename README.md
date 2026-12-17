# ClawPet

Mascota de escritorio pixel-art para Windows, hecha con Electron. Camina por encima de la barra de tareas, salta, hace backflips, se lanza en paracaídas, despega con cohetes y duerme la siesta.

## Interacción

| Gesto | Qué hace |
| --- | --- |
| Clic | Salta (cada 4.º clic, backflip) |
| Doble clic | Paracaídas |
| Arrastrar y soltar | Lanzarla; si la sueltas alta, abre el paracaídas |
| Frotar con el ratón | Caricias ❤ |
| Clic derecho / icono de la bandeja | Menú: trucos, tamaño, pausa, arranque con Windows, ocultar, salir |

## Desarrollo

```bash
npm install
npm run dev     # arranca con los logs del renderer en la terminal
npm run icons   # regenera los iconos de assets/
npm run dist    # instalador NSIS en dist/
```

## Estructura

```
src/
  main.js            proceso principal: ventana, bandeja, IPC
  preload.js         API mínima expuesta al renderer (contextBridge)
  main/settings.js   ajustes persistentes (userData/settings.json)
  main/menu.js       menú compartido (clic derecho y bandeja)
  renderer/
    index.js         arranque y bucle de frames
    config.js        paleta, glifos y constantes de física
    state.js         estado compartido
    physics.js       simulación por frame
    actions.js       trucos y comportamiento autónomo
    sprite.js        dibujado pixel-art
    particles.js     partículas
    input.js         ratón, teclado y click-through
```

## Publicar una versión

Al subir un tag `v*` (por ejemplo `git tag v1.1.0 && git push --tags`), GitHub Actions compila el instalador y lo adjunta a la release.

> El instalador no está firmado. En equipos con **Smart App Control** activado, Windows lo bloqueará hasta que se firme con un certificado de firma de código.
