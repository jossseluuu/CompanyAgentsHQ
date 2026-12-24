# 0011. Límites duros de tokens, sumados directamente de las trazas

**Contexto.** Con modelos locales el gasto en euros es cero, así que el presupuesto no frena nada: lo que se agota es el tiempo de la GPU. Hacía falta saber quién gasta y poder pararlo antes, no después.

**Decisión.**

- El consumo se suma de `traces`, sin tabla de resúmenes. Es la misma fila que ya guarda cada llamada, así que panel y auditoría no pueden discrepar. Las trazas llevan ahora sala y objetivo.
- Un tope se aplica a la empresa, a un agente o a un objetivo, por día, por mes o en total. Antes de cada llamada se estima la entrada al alza (letras, cifras, signos y emojis pesan distinto) y se reserva junto con la salida máxima. Si no cabe, se recorta la salida; si no quedan al menos 512 tokens de salida, no se llama.
- Una respuesta cortada por ese recorte no se entrega: cuenta como falta de saldo.
- Al faltar saldo, el trabajo queda bloqueado con motivo `tokens`, sin pausar al agente, y se crea una sola petición `extend_tokens` por tope. Si el dueño la rechaza, no se repite en ese periodo. Al ampliar, quitar el tope o empezar otro periodo, el trabajo se retoma solo.

- El informe diario del auditor espera a que haya trazas y a que no haya un plan ni una tarea en curso: en una empresa recién creada gastaba 3.556 tokens y retrasaba 69 s el primer plan.

**Consecuencias.** La entrada real solo se conoce después de llamar, así que el tope es tan duro como la estimación. Medida con `qwen3.5:4b` en ocho casos, la entrada real fue entre el 35 % y el 78 % de la estimada; con otro modelo podría quedarse corta y pasarse en esa diferencia. A cambio, el trabajo se detiene algo antes de agotar el saldo. Las reservas de llamadas en curso viven en la memoria del proceso: con varios procesos `worker` a la vez, cada uno podría reservar el mismo saldo y pasarse en, como mucho, las llamadas simultáneas. Con la cola en proceso, que es la de uso local, no ocurre. Si algún día sumar las trazas resulta lento, se añadirá la tabla de resúmenes con la medida delante. Los días se cuentan en UTC. Las llamadas de planificación anteriores a la migración 0004 no se pueden atribuir a su objetivo, porque ese dato no se guardaba.
