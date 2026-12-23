-- Synthetic rows for the disposable 037 database in checks.upgrade only.
DO $fixture$
DECLARE
    student uuid := '11111111-1111-4111-8111-111111111111';
    owner_id uuid := '22222222-2222-4222-8222-222222222222';
    subject uuid := '44444444-4444-4444-8444-444444444444';
    material bigint;
    question bigint;
    deck bigint;
    selection bigint;
BEGIN
    INSERT INTO auth.users(id, email) VALUES
        ('55555555-5555-4555-8555-555555555555', 'unconfirmed@example.test');
    INSERT INTO courses(id,code,name) VALUES (subject,'COMP9517','Vision');
    INSERT INTO enrollments(user_id,course_id,term,year) VALUES (student,subject,'T2',2026);

    INSERT INTO user_credits(user_id,balance) VALUES (student,900);
    INSERT INTO credit_orders(user_id,stripe_session_id,credits_amount,price_cents,status,paid_at)
        VALUES (student,'legacy-paid',1000,990,'paid',now()),
               (student,'legacy-pending',3000,2490,'pending',NULL);
    INSERT INTO credit_transactions(user_id,amount,type,ref_id) VALUES
        (student,1000,'purchase','legacy-paid'),
        (student,-100,'enrollment',subject::text);
    INSERT INTO user_feedback(user_id,content,page_url,status)
        VALUES (student,'Example','/dashboard','resolved');

    INSERT INTO artifacts(course_id,user_id,uploaded_by,file_name,file_path,file_hash,
                          file_type,status,storage_path,storage_url,doc_type)
        VALUES (subject,owner_id,owner_id,'旧试题.pdf','old/paper.pdf','legacy-proof',
                'pdf','approved','archive/test.pdf','https://example.invalid/old.pdf','past_exam')
        RETURNING id INTO material;
    INSERT INTO storage.objects(id,bucket_id,name,owner)
        VALUES (gen_random_uuid(),'artifacts','archive/test.pdf',owner_id);
    INSERT INTO artifact_chunks(artifact_id,course_id,chunk_index,content,char_count)
        VALUES (material,subject,0,'Sobel',5);
    INSERT INTO user_unlocked_files(user_id,artifact_id) VALUES (student,material);
    INSERT INTO scope_sets(course_id,user_id,name) VALUES (subject,student,'期末复习')
        RETURNING id INTO selection;
    INSERT INTO scope_set_items(scope_set_id,artifact_id) VALUES (selection,material);
    INSERT INTO outputs(course_id,user_id,output_type,scope_set_id,content)
        VALUES (subject,student,'flashcards',selection,
                '[{"front":"Sobel","back":"Edges","type":"vocab"}]') RETURNING id INTO deck;
    INSERT INTO generation_jobs(user_id,course_id,job_type,status,output_id)
        VALUES (student,subject,'flashcards','done',deck);
    INSERT INTO flashcard_mistakes(user_id,course_id,output_id,card_index,card_front,card_back)
        VALUES (student,subject,deck,0,'Sobel','Edges');

    INSERT INTO exam_questions(course_id,artifact_id,source_type,question_type,question_text,correct_answer)
        VALUES (subject,material,'past_exam','short_answer','How does Sobel work?','Gradient')
        RETURNING id INTO question;
    INSERT INTO exam_unlocks(user_id,artifact_id) VALUES (student,material);
    INSERT INTO exam_attempts(user_id,question_id,course_id,user_answer,is_correct,mistake_status)
        VALUES (student,question,subject,'Gaussian',false,'mastered');
    INSERT INTO exam_question_favorites(user_id,question_id,course_id)
        VALUES (student,question,subject);
    INSERT INTO course_content(course_id,content_type,content_json,status)
        VALUES (subject,'summary','{"title":"图像滤波"}','published');
    INSERT INTO user_content_unlocks(user_id,course_id,content_type,credits_spent)
        VALUES (student,subject,'summary',300);
    INSERT INTO planner_progress(user_id,course_id,item_type,item_id)
        VALUES (student,subject,'kp','edge-1');
    INSERT INTO classrooms(user_id,course_id,title,scenes)
        VALUES (student,subject,'图像滤波','[{"title":"边缘"}]');

    INSERT INTO block_notes(user_id,course_id,page,content) VALUES
        (student::text,subject::text,1,'[{"type":"paragraph","content":"旧笔记"}]'),
        (student::text,NULL,1,'[{"type":"paragraph","content":"全局"}]');
    INSERT INTO user_notes(user_id,course_id,image_url,storage_path)
        VALUES (student,subject,'https://example.invalid/example.png','old/example.png');
    INSERT INTO api_keys(provider,api_key,updated_at)
        VALUES ('gemini','fixture-old',now()-interval '1 day'),('gemini','fixture-current',now());
END;
$fixture$;
