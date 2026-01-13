import './style.css'
import { createClient } from '@supabase/supabase-js'

// Supabase 설정
const SUPABASE_URL = 'https://jonvnaleorvfimbmokal.supabase.co'
const SUPABASE_ANON_KEY = 'sb_publishable_p4Hnlmskf-CR-JZFGH-U8Q_iHLk12wI'
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

// [디버깅용] 여기에 구글 API 키를 직접 입력하세요! (따옴표 안에 입력)
const DEBUG_API_KEY = ""
// 상태 관리
interface Quiz {
    question: string;
    answer: string;
}

let currentQuizzes: Quiz[] = [];
let currentQuestionIndex = 0;
let score = 0;
let profileId: string | null = null;
let nickname: string = '';

// DOM 요소
const screens = {
    start: document.getElementById('start-screen')!,
    loading: document.getElementById('loading-screen')!,
    quiz: document.getElementById('quiz-screen')!,
    result: document.getElementById('result-screen')!
};

const nicknameInput = document.getElementById('nickname-input') as HTMLInputElement;
const startBtn = document.getElementById('start-btn')!;
const questionText = document.getElementById('question-text')!;
const questionNumber = document.getElementById('question-number')!;
const progressFill = document.getElementById('progress-fill')!;
const answerInput = document.getElementById('answer-input') as HTMLInputElement;
const submitAnswerBtn = document.getElementById('submit-answer-btn') as HTMLButtonElement;
const feedback = document.getElementById('feedback')!;
const finalScore = document.getElementById('final-score')!;
const historyList = document.getElementById('history-list')!;
const restartBtn = document.getElementById('restart-btn')!;

// 유틸리티: 화면 전환
function showScreen(screenId: keyof typeof screens) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    screens[screenId].classList.add('active');
}

// 이벤트 리스너: 시작하기
startBtn.addEventListener('click', async () => {
    nickname = nicknameInput.value.trim();
    if (!nickname) {
        alert('닉네임을 입력해주세요!');
        return;
    }

    if (!DEBUG_API_KEY) {
        const inputKey = prompt("API Key가 설정되지 않았습니다. 테스트를 위해 Gemini API Key를 입력해주세요:");
        if (!inputKey) return;
        // 임시로 전역 변수처럼 취급 (재시작 전까지 유효하지만 여기선 1회성)
        // 실제로는 아래 invoke에서 inputKey를 사용

        showScreen('loading');
        await runQuizSequence(inputKey);
        return;
    }

    showScreen('loading');
    await runQuizSequence(DEBUG_API_KEY);
});

async function runQuizSequence(apiKey: string) {
    try {
        // 1. 프로필 생성 또는 조회
        const { data: profileData, error: profileError } = await supabase
            .from('profiles')
            .upsert({ nickname }, { onConflict: 'nickname' })
            .select()
            .single();

        if (profileError) throw profileError;
        profileId = profileData.id;

        // 2. 퀴즈 생성 (Edge Function 호출 - API Key 전달)
        const { data: quizData, error: quizError } = await supabase.functions.invoke('generate-quiz', {
            body: { debugApiKey: apiKey }
        });

        if (quizError) throw quizError;

        // Edge Function 내부에서 정의한 에러 필드가 있는지 확인
        if (quizData && quizData.error) {
            throw new Error(quizData.error);
        }

        if (!quizData?.quizzes) {
            throw new Error('퀴즈 데이터를 불러오지 못했습니다.');
        }

        currentQuizzes = quizData.quizzes;
        currentQuestionIndex = 0;
        score = 0;

        startQuiz();
    } catch (error: any) {
        console.error("Quiz Start Error:", error);

        let errorMessage = error.message || '다시 시도해주세요.';

        // Supabase SDK 에러 내부의 상세 JSON 메시지 추출 시도
        if (error.context) {
            try {
                const body = (typeof error.context.json === 'function')
                    ? await error.context.json()
                    : error.context.json;

                if (body && body.error) errorMessage = body.error;
            } catch (e) {
                console.error("Error parsing error context:", e);
            }
        }

        alert('오류가 발생했습니다:\n' + errorMessage);
        showScreen('start');
        alert('오류가 발생했습니다:\n' + errorMessage);
        showScreen('start');
    }
}

// 퀴즈 시작
function startQuiz() {
    showScreen('quiz');
    displayQuestion();
}

// 질문 표시
function displayQuestion() {
    const quiz = currentQuizzes[currentQuestionIndex];
    questionText.textContent = quiz.question;
    questionNumber.textContent = `문제 ${currentQuestionIndex + 1} / 10`;
    progressFill.style.width = `${((currentQuestionIndex + 1) / 10) * 100}%`;
    answerInput.value = '';
    answerInput.focus();
    feedback.textContent = '';
    feedback.className = 'feedback';
}

// 정답 제출
submitAnswerBtn.addEventListener('click', handleAnswer);
answerInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') handleAnswer();
});

async function handleAnswer() {
    const userAnswer = answerInput.value.trim().replace(/\s/g, '');
    const correctAnswer = currentQuizzes[currentQuestionIndex].answer.trim().replace(/\s/g, '');

    if (userAnswer === correctAnswer) {
        feedback.textContent = '🎉 정답입니다!';
        feedback.className = 'feedback correct';
        score++;
    } else {
        feedback.textContent = `❌ 아쉬워요! 정답은 [${currentQuizzes[currentQuestionIndex].answer}] 입니다.`;
        feedback.className = 'feedback wrong';
    }

    // 잠시 후 다음 문제로
    answerInput.disabled = true;
    submitAnswerBtn.disabled = true;

    setTimeout(async () => {
        answerInput.disabled = false;
        submitAnswerBtn.disabled = false;
        currentQuestionIndex++;

        if (currentQuestionIndex < 10) {
            displayQuestion();
        } else {
            await finishQuiz();
        }
    }, 1500);
}

// 퀴즈 종료 및 결과 저장
async function finishQuiz() {
    showScreen('loading');

    try {
        // 결과 저장
        const { error: saveError } = await supabase
            .from('quiz_results')
            .insert({
                profile_id: profileId,
                score: score
            });

        if (saveError) throw saveError;

        // 최종 점수 표시
        finalScore.textContent = `${score} / 10`;

        // 히스토리 불러오기
        await loadHistory();

        showScreen('result');
    } catch (error) {
        console.error(error);
        alert('결과 저장 중 오류가 발생했습니다.');
        showScreen('result');
    }
}

// 히스토리 로드
async function loadHistory() {
    const { data, error } = await supabase
        .from('quiz_results')
        .select('score, completed_at')
        .eq('profile_id', profileId)
        .order('completed_at', { ascending: false })
        .limit(5);

    if (error) {
        console.error(error);
        return;
    }

    historyList.innerHTML = '';
    data.forEach((item: any) => {
        const date = new Date(item.completed_at).toLocaleDateString('ko-KR');
        const li = document.createElement('li');
        li.className = 'history-item';
        li.innerHTML = `<span>${date}</span> <span>${item.score}점</span>`;
        historyList.appendChild(li);
    });
}

// 다시 하기
restartBtn.addEventListener('click', () => {
    showScreen('start');
});
