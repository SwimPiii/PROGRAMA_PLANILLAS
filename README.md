# Planillas de ajedrez

Aplicación independiente para analizar una partida PGN con Stockfish en el dispositivo y generar una planilla PDF. No utiliza Firebase ni Cloudflare y no sube las partidas a un servidor.

## Uso

Selecciona un archivo PGN o pega una partida, elige el número y el bando de la primera jugada que quieres analizar y pulsa **Analizar partida**. Las jugadas anteriores figuran como teoría sin valoración: por ejemplo, al empezar en la 10 de negras, la 10 de blancas también será teoría. Se admite una partida por análisis, con comentarios y anotaciones PGN. El motor analiza cada posición hasta completar las seis alternativas disponibles a profundidad 20 o durante un máximo de 30 segundos, lo que suceda antes. Si hay menos de seis jugadas legales, analiza las disponibles. Se muestra la profundidad alcanzada: no se garantiza que llegue a 20 dentro del límite.

La valoración es desde las blancas. Cada posición se analiza por separado: son estimaciones que pueden cambiar entre jugadas consecutivas incluso cuando ambas son la primera opción, pues los análisis exploran árboles distintos. La opción indica el puesto de la jugada entre las hasta seis líneas analizadas / cuántas opciones aguantan. Aguantar significa no dejar al rival una ventaja de 0,90 peones o más: para blancas se aceptan valoraciones superiores a −0,90 y para negras inferiores a +0,90. Un mate a favor cuenta como aceptable y uno en contra no. Si ninguna aguanta, la mejor se muestra como `1/0`. Si la jugada no está entre las opciones analizadas, se muestra `Fuera/N` y se analiza la posición resultante durante hasta 30 segundos adicionales para obtener su valoración; no se inventa una clasificación exacta fuera de las seis opciones. La profundidad mostrada corresponde al análisis de alternativas, no al análisis adicional.

Al finalizar, se muestra para cada jugador el número y porcentaje de jugadas de primera a sexta opción y de jugadas fuera de las alternativas analizadas. Se calcula sobre las jugadas analizadas de ese jugador, sin incluir teoría, y se redondea a una décima; si no tiene jugadas analizadas se muestra «—» como porcentaje. Otro cuadro cuenta las posiciones en las que cada jugador tenía 6 o más, 5, 4, 3, 2, 1 o ninguna opción que aguantara antes de jugar. Como se analizan hasta seis alternativas, «6 o más» significa que las seis aguantan y puede haber otras. Ambos cuadros también se incluyen en el PDF. Añade notas por fila y genera el PDF. El diseño mantiene dos columnas como la plantilla, pero reparte automáticamente las filas y las notas extensas entre páginas para que no se corten. Si el navegador permite elegir archivo de destino, aparece el selector; si no, el PDF se descarga según su configuración. Si el navegador rechaza la escritura en la ubicación elegida, se avisa y se solicita la descarga; el archivo elegido podría quedar vacío. Los resultados y notas están solo en la memoria de la página: no cierres ni recargues antes de guardar el PDF.

El análisis es intensivo y puede tardar muchos minutos. Mantén la pestaña abierta y el dispositivo conectado a la corriente. Los navegadores móviles pueden suspender las pestañas en segundo plano. El botón **Cancelar análisis** detiene el motor. Si no se completa ninguna profundidad con todas las opciones, se muestra un error en lugar de dar una valoración incompleta.

El límite de búsqueda lo gestiona Stockfish. Si el motor no confirma el final en 15 segundos adicionales, se reinicia y se utiliza la última profundidad completa recibida, indicando el incidente en pantalla. El reinicio puede alargar la espera, pero no amplía el tiempo de búsqueda configurado.

## Desarrollo

Con Node.js 20.19+ o 22.12+:

```sh
npm ci
npm test
npm run build
npm run dev
```

La aplicación se sirve por HTTP; no se debe abrir el HTML directamente con `file://`. El flujo de GitHub Actions construye y publica `dist` en GitHub Pages cuando Pages está configurado con origen **GitHub Actions**.

## Componentes

- [Stockfish.js 19 Lite WASM single-threaded, v19.0.2](https://github.com/nmrugg/stockfish.js/tree/v19.0.2), el mismo motor y archivos JS/WASM de Estudio de ajedrez; licencia GPLv3 completa en `public/engine/COPYING.txt`. Los archivos antiguos no se cargan en esta versión. Los límites de análisis no cambian.
- [chess.js](https://github.com/jhlywa/chess.js) para PGN y reglas de ajedrez.
- [jsPDF](https://github.com/parallax/jsPDF) para la creación local del PDF.


### Margen de maniobra y exportación para el entrenador

La columna **M30/50** muestra cuántas de las alternativas analizadas quedan a 0,30 y 0,50 peones o menos de la mejor jugada del bando que mueve. Ejemplo: `1/3` significa una opción dentro de 0,30 y tres dentro de 0,50. Esto conserva la métrica original de opciones que aguantan y mide la restricción relativa incluso cuando el bando ya está peor. Los mates del mismo signo cuentan como el mismo desenlace sin convertir su distancia en centipeones. Se mantienen los límites actuales de 30 segundos, profundidad 20 y hasta seis alternativas; los recuentos se limitan a las líneas calculadas, no miden dificultad humana por sí solos. El cuadro de distribución aparece en la web y en el PDF.

**Exportar análisis (JSON)** descarga localmente el PGN original, sus cabeceras, las anotaciones, el inicio del análisis, las posiciones FEN antes y después, el turno, la jugada real, las alternativas y sus variantes UCI, las valoraciones desde blancas, la profundidad y la fuente de la evaluación, los recuentos absolutos y relativos y los resúmenes por jugador. Las jugadas teóricas se exportan sin inventar valoraciones. Las pérdidas de centipeones comparables solo se informan cuando ambas valoraciones proceden del mismo análisis de alternativas; para jugadas fuera de MultiPV la evaluación es de una búsqueda separada y se marca expresamente. No se envía ningún archivo automáticamente.
