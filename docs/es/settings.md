# Ajustes

Pulsa el icono de la extensión. Los cambios se guardan automáticamente. El idioma de la interfaz es independiente del idioma de destino; puedes seguir el del navegador o elegir entre 12 idiomas. El tema puede ser claro, oscuro o del sistema.

El modo básico ofrece OpenAI, Anthropic y Google. El modo avanzado ofrece 13 proveedores y guarda clave, modelo, endpoint y razonamiento por proveedor. Al cambiar de modo se conserva el idioma de destino, inicialmente inglés, y puedes escribir uno personalizado. El modo básico traduce con el modelo y el endpoint predeterminados del proveedor y no modifica los guardados en el modo avanzado. Cloudflare AI Gateway conserva su endpoint porque contiene tu ID de cuenta.

**Actualizar modelos** consulta el catálogo del proveedor. También puede consultarlo al cambiar proveedor, clave o endpoint. Si falla, muestra sugerencias integradas; puedes filtrar o escribir un ID. **Rellenar predeterminado** restablece el campo correspondiente.

## Idioma e instrucciones

El botón junto a la selección, el menú contextual y la traducción de páginas usan el idioma de destino y las instrucciones adicionales del modo avanzado, por ejemplo «Conserva la terminología técnica». El botón también indica al modelo el idioma de origen detectado.

## Razonamiento y comportamiento

En modo avanzado, **Override reasoning** permite elegir `none`, `minimal`, `low`, `medium`, `high` o `xhigh`, inicialmente `low`. Desactivado usa valores económicos para los modelos recomendados y los del proveedor para otros. Los niveles no compatibles pueden ignorarse o rechazarse. Qwen Flash interpreta None como pensamiento desactivado y los demás niveles como activado.  El modo básico no aplica la anulación. El modelo puede ignorar o rechazar niveles; más razonamiento puede aumentar coste y espera. La extensión no impone un límite de tokens de salida, pero el proveedor sí puede hacerlo.

Ambos modos incluyen el botón de selección, activado inicialmente; mantener ventanas abiertas, desactivado inicialmente; y ocultación de datos sensibles, activada inicialmente. El modo avanzado añade la depuración, desactivada inicialmente. Mantener ventanas permite varias traducciones. La ocultación reconoce correos, teléfonos, números de tarjeta, SSN estadounidenses y SIN canadienses, pero puede omitir datos. Los valores ocultados no se restauran en el texto traducido.

Ajustes y claves usan `chrome.storage.sync` y pueden sincronizarse entre dispositivos. Sin depuración solo se registran advertencias y errores, aunque los errores pueden incluir contenido. Consulta [Privacidad](/es/privacy).
