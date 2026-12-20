begin;

create or replace function public.apply_caption_enrichment_results(
    p_job_id uuid,
    p_worker_id text,
    p_results jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_caption_job_id uuid;
    v_user_id uuid;
begin
    if p_results is null or jsonb_typeof(p_results) <> 'array' then
        raise exception 'caption_enrichment_invalid_results';
    end if;

    select caption_job_id, user_id
      into v_caption_job_id, v_user_id
      from public.caption_enrichment_jobs
     where id = p_job_id
       and worker_id = p_worker_id
       and status = 'processing'
     for update;

    if not found then
        raise exception 'caption_enrichment_job_not_leased';
    end if;

    update public.caption_timeline_edits as edits
       set segments = coalesce(
               (
                   select jsonb_agg(
                       case
                           when matched.result is not null
                                and coalesce(item.segment ->> 'enriched_from', '')
                                    is distinct from item.segment ->> 'text'
                           then item.segment || jsonb_build_object(
                               'roman_text', matched.result ->> 'roman_text',
                               'urdu_text', matched.result ->> 'urdu_text',
                               'emphasis',
                                   case
                                       when item.segment ->> 'emphasis_source' = 'user'
                                            or coalesce(
                                                (item.segment ->> 'emphasis_removed')::boolean,
                                                false
                                            )
                                       then coalesce(item.segment -> 'emphasis', 'null'::jsonb)
                                       else coalesce(matched.result -> 'emphasis', 'null'::jsonb)
                                   end,
                               'emphasis_source',
                                   case
                                       when item.segment ->> 'emphasis_source' = 'user'
                                            or coalesce(
                                                (item.segment ->> 'emphasis_removed')::boolean,
                                                false
                                            )
                                       then '"user"'::jsonb
                                       else '"auto"'::jsonb
                                   end,
                               'emphasis_removed',
                                   case
                                       when item.segment ->> 'emphasis_source' = 'user'
                                            or coalesce(
                                                (item.segment ->> 'emphasis_removed')::boolean,
                                                false
                                            )
                                       then coalesce(item.segment -> 'emphasis_removed', 'false'::jsonb)
                                       else 'false'::jsonb
                                   end,
                               'emphasis_anchor_word_id',
                                   case
                                       when item.segment ->> 'emphasis_source' = 'user'
                                            or coalesce(
                                                (item.segment ->> 'emphasis_removed')::boolean,
                                                false
                                            )
                                       then coalesce(
                                           item.segment -> 'emphasis_anchor_word_id',
                                           'null'::jsonb
                                       )
                                       else 'null'::jsonb
                                   end,
                               'emphasis_anchor_time',
                                   case
                                       when item.segment ->> 'emphasis_source' = 'user'
                                            or coalesce(
                                                (item.segment ->> 'emphasis_removed')::boolean,
                                                false
                                            )
                                       then coalesce(
                                           item.segment -> 'emphasis_anchor_time',
                                           'null'::jsonb
                                       )
                                       else 'null'::jsonb
                                   end,
                               'enriched_from', matched.result ->> 'source_text'
                           )
                           else item.segment
                       end
                       order by item.ordinality
                   )
                     from jsonb_array_elements(edits.segments)
                          with ordinality as item(segment, ordinality)
                     left join lateral (
                         select result.value as result
                           from jsonb_array_elements(p_results) as result(value)
                          where result.value ->> 'id' = item.segment ->> 'id'
                            and result.value ->> 'source_text' = item.segment ->> 'text'
                          limit 1
                     ) as matched on true
               ),
               '[]'::jsonb
           ),
           version = edits.version + 1,
           updated_at = now()
     where edits.job_id = v_caption_job_id
       and edits.user_id = v_user_id;

    if not found then
        raise exception 'caption_enrichment_timeline_missing';
    end if;

    update public.caption_enrichment_jobs
       set status = 'completed',
           error_message = null,
           lease_expires_at = null,
           completed_at = now(),
           updated_at = now()
     where id = p_job_id
       and worker_id = p_worker_id
       and status = 'processing';
end;
$$;

revoke all on function public.apply_caption_enrichment_results(uuid, text, jsonb)
    from public, anon, authenticated;
grant execute on function public.apply_caption_enrichment_results(uuid, text, jsonb)
    to service_role;

commit;
