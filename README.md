# ClawPet

Mascota de escritorio pixel-art para Windows, hecha con Electron. Camina por encima de la barra de tareas, salta, hace backflips, se lanza en paracaídas, despega con cohetes y duerme la siesta.

Tiene vida propia:

- **Necesidades**: hambre, energía y ánimo bajan con el tiempo (también con la app cerrada, con un mínimo). Cansada duerme más, triste baila menos y con hambre sueña con manzanas. Lo notarás en su cara, y si algo va mal verás un bocadillo sobre su cabeza (manzana, "z" o corazón roto). Los porcentajes están en el menú.
- **Comida**: dale galletas, peces o manzanas desde el menú; irá a por ellas, aunque tenga que saltar.
- **Ventanas**: aterriza sobre las ventanas abiertas, sube a ellas con cohetes, viaja encima si las mueves y se cae si las cierras.
- **Cursor**: a veces te persigue, y se asusta si pasas el ratón muy rápido.
- **Varios monitores**: camina (o sale disparada) de una pantalla a la de al lado.

## Interacción

| Gesto | Qué hace |
| --- | --- |
| Clic | Salta (cada 4.º clic, backflip) |
| Doble clic | Paracaídas |
| Arrastrar y soltar | Lanzarla; si la sueltas alta, abre el paracaídas |
| Frotar con el ratón | Caricias ❤ |
| Clic derecho / icono de la bandeja | Menú: comida, trucos, tamaño, pausa, trepar ventanas, cambiar de monitor, arranque con Windows, ocultar, salir |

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
  main/window-watcher.js  bordes visibles de otras ventanas (PowerShell + user32/dwmapi)
  renderer/
    index.js         arranque y bucle de frames
    config.js        paleta, glifos y constantes de física
    state.js         estado compartido
    physics.js       simulación por frame
    actions.js       trucos y comportamiento autónomo
    sprite.js        dibujado pixel-art
    particles.js     partículas
    input.js         ratón, teclado y click-through
    world.js         suelo, plataformas (ventanas) y monitores vecinos
    needs.js         hambre/energía/ánimo
    food.js          comida que cae y se come
```

## Publicar una versión

Al subir un tag `v*` (por ejemplo `git tag v1.1.0 && git push --tags`), GitHub Actions compila el instalador y lo adjunta a la release.

> El instalador no está firmado. En equipos con **Smart App Control** activado, Windows lo bloqueará hasta que se firme con un certificado de firma de código.
