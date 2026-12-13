use std::fs;

use crate::browser_pane_files::file_prompt_answer;

#[test]
fn picked_files_answer_the_prompt_and_nothing_cancels_it() {
    let dir = std::env::temp_dir().join(format!("mokun-upload-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    let file = dir.join("cv.pdf");
    fs::write(&file, b"%PDF").expect("write");
    let answer = file_prompt_answer("prompt-3", &[file.clone(), dir.clone()]);
    assert_eq!(answer["accept"], true);
    assert_eq!(answer["files"], serde_json::json!([file.to_string_lossy()]));
    assert_eq!(
        file_prompt_answer("prompt-3", &[]),
        serde_json::json!({ "id": "prompt-3", "accept": false })
    );
    fs::remove_dir_all(&dir).expect("cleanup");
}
