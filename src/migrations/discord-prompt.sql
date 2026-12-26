-- Bind the first parameter to the one verified discord:<application>:<guild> that owns the legacy instructions.
INSERT INTO settings(id, value)
SELECT 10, json_object(?1, json_object(
    'instructions', json_extract(s.value, '$.instructions'),
    'version', lower(hex(randomblob(16)))
))
FROM settings s
WHERE s.id = 1
  AND json_type(s.value, '$.instructions') = 'text'
  AND length(trim(json_extract(s.value, '$.instructions'))) > 0
  AND ?1 LIKE 'discord:%:%' AND ?1 NOT LIKE 'discord:%:%:%'
  AND EXISTS (
    SELECT 1 FROM json_each(s.value, '$.libraries') lib, json_each(lib.value, '$.groups') g
    WHERE g.value = ?1
  )
ON CONFLICT(id) DO UPDATE SET value = json_patch(settings.value, excluded.value)
WHERE json_type(settings.value, '$."' || ?1 || '"') IS NULL;
