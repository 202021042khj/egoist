## 공통 코드 규칙 (egoist rules.common)

React + TypeScript 프로젝트에서 스타일 방식(CSS Modules · styled-components · Tailwind)과 프레임워크(Vite SPA · Next.js)에 관계없이 지키는 규칙이다. 규칙 검사기(`rules.common.json`)가 아래 문장을 근거로 찾으므로 문장을 고치면 검사 규칙의 `doc` 도 같이 고친다.

### 파일 · 폴더

- 부품 파일(`.tsx` 컴포넌트)에는 훅을 정의하지 않는다. 훅은 쓰는 부품 가까이 `use*.ts` 로 둔다(JSX 를 돌려주면 `use*.tsx`, 파일명 = 훅 이름).
- 컴포넌트 파일은 컴포넌트(와 타입)만 내보낸다. 훅 · Context 객체 · 유틸 함수 · 상수를 같이 내보내면 Fast Refresh 가 페이지 전체를 새로 고친다.
- JSX 없는 묶음(re-export) 파일은 `.ts`로 둔다.
- Context 객체는 `*Context.ts` 파일에 따로 두고, Provider 컴포넌트(`*Provider.tsx`)와 읽는 훅(`use*.ts`)도 각각 다른 파일로 둔다.
- Context 세 파일 이름은 같은 머리말로 맞춘다(`ThemeContext.ts` · `ThemeProvider.tsx` · `useTheme.ts`).
- `lib/` 에는 함수 · 상수만 두고 훅과 `.tsx` 는 두지 않는다.
- `hooks/` 에는 훅만 모은다(함수 · 상수는 `lib/`).
- `constants/` 에는 값만 두고 함수는 두지 않는다(계산 함수는 `lib/`).
- 로딩 스켈레톤은 별도 `*Skeleton.tsx` 파일로 분리한다.
- 컴포넌트 파일명은 파스칼 케이스로 짓고 내보내는 컴포넌트 이름과 같게 한다.
- 한 파일이 영역 컴포넌트 여러 개를 내보내지 않는다(그 파일에서만 쓰는 작은 부품은 export 없이 아래쪽에 둔다).
- 화면의 독립 영역 컴포넌트는 `…Section` 접미사를 쓴다.
- 여러 부품이 같이 쓰는 계산은 `lib.ts`, 필터 · 옵션 · 정적 데이터는 `constants.ts`, 임시 데이터는 `mockData.ts` 로 뺀다.
- api 파일에는 호출과 요청 · 응답 타입만 둔다(라벨 표 · 변환 계산을 두지 않는다).
- 같은 요청은 데이터 훅 하나로만 부르고 다른 곳은 그 훅을 가져다 쓴다.

### 코드 스타일

- 컴포넌트와 함수는 `const X = (...) => {}` 화살표 함수로 쓰고 `function` 선언을 쓰지 않는다.
- `export default`는 `const` 선언 뒤 이름으로 따로 내보낸다.
- 단순 반복에는 `for`문 대신 `map` · `filter` · `reduce` · `flatMap`을 쓴다(중간에 멈춰야 하는 반복은 예외).
- Props 이름은 넘기는 변수 · 함수 이름과 같게 한다(`onX={onX}`, `setX={setX}`).
- import 순서는 react → 라이브러리 → 공용 별칭(`@/…`) → 상위 폴더(`../`) → 같은 폴더(`./`) → 스타일 파일(맨 끝)로 한다.

### 오류 · 보안 · 테스트

- 본문은 일반 텍스트로만 그리고 `dangerouslySetInnerHTML` · `innerHTML` 을 쓰지 않는다(XSS 방어 정책을 먼저 합의한다).
- 오류 객체의 `e.message` 를 화면 · 토스트에 직접 내지 않는다(사용자용 문구로 바꿔 보인다).
- 백엔드 실패는 오류 경계로 던지지 않고 화면이 오류 상태로 그린다(오류 경계는 그리기 오류용).
- 고친 버그는 다시 깨지지 않게 그 입력으로 테스트를 남긴다.

### 폼 · 접근성

- 필수 입력이 비어 있다고 제출 버튼을 `disabled`로 막지 않는다(보내는 중에만 쓴다).
- 필수 칸 라벨에는 필수 표시를 붙이고 오류 칸에는 `aria-invalid`를 단다.
- 작성 중 내용이 바뀐 채 떠나면 `beforeunload` 경고와 이탈 확인 모달을 함께 둔다.

### CSS 파일 (프로젝트마다 달라 경고만)

- `outline: none` 은 쓰지 않는다(초점 링은 투명하게 바꿔 고대비 모드에서도 보이게 한다).
- 길이 `0`에도 단위를 붙인다(`0px`).
- 애니메이션을 쓰는 CSS 파일은 `@media (prefers-reduced-motion: reduce)`를 존중한다.
