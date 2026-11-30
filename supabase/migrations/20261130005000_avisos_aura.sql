-- Motor tipo Muse, fase C (docs/17 §3.4): los avisos de Aura por su cuenta salen por la misma
-- tabla que los recordatorios (push con la app cerrada). Tipos nuevos: seguimiento ("¿lo
-- hiciste?"), empezar ("¿ya empezaste?") y meta (una meta atrasada). Ya existía
-- sobrecarga_manana. Los avisos de Aura sin tarea llevan task_id nulo.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'recordatorio', 'sal_pronto', 'sal_ahora', 'llegada', 'cercania', 'sobrecarga_manana',
  'resumen', 'repaso', 'compartida', 'conflicto', 'seguimiento', 'empezar', 'meta'
));
