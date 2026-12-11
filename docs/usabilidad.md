# Pruebas de usabilidad

Protocolo para validar que una persona mayor o sin experiencia técnica puede usar PostQKey sola.

## Sesiones

- 2 rondas, 30 minutos cada una, con datos de prueba (nunca contraseñas reales).
- Quien observa no ayuda salvo que la persona se trabe más de 2 minutos; se anota dónde.

## Tareas

1. Crear la bóveda (frase, pendrive, kit de emergencia).
2. Agregar una cuenta y cambiar su clave con el asistente.
3. Cerrar y volver a abrir con frase + pendrive.
4. Recuperar el acceso con el kit de emergencia.

## Qué se mide

| Tarea | ¿La completó? | Tiempo | Dudas o errores |
| --- | --- | --- | --- |
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |

Al final, cuestionario SUS (System Usability Scale, 10 preguntas). Se registra la puntuación de cada ronda y los cambios hechos entre una y otra.

## Guion para quien observa

1. "Vamos a probar la app, no a vos. Si algo no se entiende, es culpa de la app."
2. "Pensá en voz alta: contame qué buscás y qué esperás que pase."
3. Leer la tarea en voz alta, sin decir el nombre de ningún botón.
4. No señalar la pantalla. Si pregunta "¿y ahora?", responder "¿qué te parece que habría que hacer?".
5. Anotar textual cada duda: esas frases son las que después cambian los textos de la app.

## Cuestionario SUS

Del 1 (muy en desacuerdo) al 5 (muy de acuerdo):

1. Creo que me gustaría usar esta app seguido.
2. La app me pareció más complicada de lo necesario.
3. La app me pareció fácil de usar.
4. Creo que necesitaría ayuda de alguien para poder usarla.
5. Las distintas partes de la app están bien integradas.
6. Encontré demasiadas cosas que no cierran.
7. Imagino que la mayoría de la gente aprendería a usarla muy rápido.
8. La app me pareció muy engorrosa.
9. Me sentí con confianza usando la app.
10. Tuve que aprender muchas cosas antes de poder usarla.

**Puntaje:** en las preguntas impares se resta 1 a la respuesta; en las pares, se resta la respuesta a 5. Se suman los diez valores y se multiplica por 2,5 (resultado de 0 a 100). Más de 68 es aceptable; el objetivo de PostQKey es **80 o más**.

## Lo que ya se verifica en forma automática

En cada push, [a11y.e2e.mjs](../test/e2e/a11y.e2e.mjs) recorre 28 pantallas en modo claro y oscuro con axe-core (WCAG 2.2 A y AA), comprueba que haya un solo título por pantalla y que todo se pueda usar con el teclado y con el foco visible. Eso no reemplaza a una persona real: mide si la app es *accesible*, no si es *fácil*.

## Resultados

_Pendiente de la primera ronda._
